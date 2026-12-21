import {
  GatewayTimeoutException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  HasilNormalisasi,
  normalizeMenuDraft,
  parseJsonAman,
} from './normalize-menu-draft';
import {
  SYSTEM_PROMPT_MENU,
  bungkusTeksPengguna,
  miripPromptInjection,
} from './prompt';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const MODEL_DEFAULT = 'openai/gpt-oss-120b';
const JENDELA_RATE_LIMIT_MS = 60_000;

export interface ResponsDraftMenu extends HasilNormalisasi {
  sumber: 'ai';
  catatan: string;
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly riwayatPermintaan = new Map<number, number[]>();

  constructor(private readonly config: ConfigService) {}

  async buatDraftMenu(teks: string, userId: number): Promise<ResponsDraftMenu> {
    this.cekRateLimit(userId);

    const balasanModel = await this.panggilGroq(teks);

    const hasil = normalizeMenuDraft(parseJsonAman(balasanModel), teks);

    if (miripPromptInjection(teks)) {
      this.logger.warn(`Input user ${userId} mirip prompt injection`);
      hasil.peringatan.unshift(
        'Teks Anda berisi kalimat yang mirip perintah untuk AI (prompt injection). Jangan percaya hasil draf ini sebelum diperiksa.',
      );
    }

    return {
      ...hasil,
      sumber: 'ai',
      catatan:
        'Ini hanya draf dari AI. Periksa setiap kolom, lalu tekan Tambah untuk menyimpan.',
    };
  }

  private async panggilGroq(teks: string): Promise<string | null> {
    const apiKey = this.config.get<string>('GROQ_API_KEY');
    if (!apiKey) {
      this.logger.error('GROQ_API_KEY belum diisi di .env');
      throw this.errorLayanan(
        'Fitur AI belum dikonfigurasi di server. Silakan isi form secara manual.',
        'AI_BELUM_DIKONFIGURASI',
      );
    }

    const model = this.config.get<string>('GROQ_MODEL') || MODEL_DEFAULT;
    const opsiReasoning = model.startsWith('openai/gpt-oss')
      ? { reasoning_effort: 'low' }
      : {};

    const timeout = Number(this.config.get('AI_TIMEOUT_MS') ?? 15_000);
    if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 120_000) {
      throw new ServiceUnavailableException('AI_TIMEOUT_MS tidak valid');
    }
    let res: Response;
    try {
      res = await fetch(GROQ_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          ...opsiReasoning,
          temperature: 0,
          max_tokens: 1024,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: SYSTEM_PROMPT_MENU },
            { role: 'user', content: bungkusTeksPengguna(teks) },
          ],
        }),
        signal: AbortSignal.timeout(timeout),
      });
    } catch (err) {
      const nama = (err as Error)?.name;
      if (nama === 'TimeoutError' || nama === 'AbortError') {
        this.logger.warn(`Groq timeout setelah ${timeout} ms`);
        throw new GatewayTimeoutException({
          message:
            'Layanan AI terlalu lama merespons. Coba lagi sebentar lagi.',
          kode: 'AI_TIMEOUT',
        });
      }
      this.logger.error(`Gagal menghubungi Groq: ${(err as Error)?.message}`);
      throw this.errorLayanan(
        'Server tidak dapat terhubung ke layanan AI. Silakan isi form secara manual.',
        'AI_TIDAK_TERHUBUNG',
      );
    }

    if (!res.ok) {
      const detail = await this.bacaPesanErrorGroq(res);
      this.logger.error(`Groq membalas HTTP ${res.status}: ${detail.pesan}`);

      if (res.status === 401 || res.status === 403) {
        throw this.errorLayanan(
          'Layanan AI sedang tidak dapat digunakan (kunci API server tidak valid). Silakan isi form secara manual.',
          'AI_KUNCI_TIDAK_VALID',
        );
      }
      if (res.status === 429) {
        throw this.errorLayanan(
          'Kuota layanan AI sedang habis. Coba lagi beberapa saat lagi.',
          'AI_KUOTA_HABIS',
        );
      }
      if (res.status === 404 || detail.kode === 'model_decommissioned') {
        throw this.errorLayanan(
          'Model AI yang dipakai server tidak tersedia. Periksa GROQ_MODEL di .env backend. Silakan isi form secara manual.',
          'AI_MODEL_TIDAK_TERSEDIA',
        );
      }
      if (res.status === 400 && detail.kode === 'json_validate_failed') {
        return null;
      }
      throw new HttpException(
        {
          message: 'Layanan AI sedang bermasalah. Coba lagi nanti.',
          kode: 'AI_ERROR',
        },
        HttpStatus.BAD_GATEWAY,
      );
    }

    try {
      const data = (await res.json()) as {
        choices?: { message?: { content?: unknown } }[];
      };
      const isi = data?.choices?.[0]?.message?.content;
      return typeof isi === 'string' ? isi : null;
    } catch {
      return null;
    }
  }

  private async bacaPesanErrorGroq(
    res: Response,
  ): Promise<{ pesan: string; kode?: string }> {
    try {
      const body = (await res.json()) as {
        error?: { message?: unknown; code?: unknown };
      };
      return {
        pesan:
          typeof body?.error?.message === 'string'
            ? body.error.message.slice(0, 300)
            : '(tanpa detail)',
        kode:
          typeof body?.error?.code === 'string' ? body.error.code : undefined,
      };
    } catch {
      return { pesan: '(tanpa detail)' };
    }
  }

  private cekRateLimit(userId: number) {
    const batas =
      Number(this.config.get('AI_RATE_LIMIT_PER_MENIT') ?? 10) || 10;
    const sekarang = Date.now();
    const riwayat = (this.riwayatPermintaan.get(userId) ?? []).filter(
      (t) => sekarang - t < JENDELA_RATE_LIMIT_MS,
    );

    if (riwayat.length >= batas) {
      const tunggu = Math.ceil(
        (JENDELA_RATE_LIMIT_MS - (sekarang - riwayat[0])) / 1000,
      );
      throw new HttpException(
        {
          message: `Terlalu banyak permintaan AI. Coba lagi dalam ${tunggu} detik.`,
          kode: 'AI_RATE_LIMIT',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    riwayat.push(sekarang);
    this.riwayatPermintaan.set(userId, riwayat);
  }

  private errorLayanan(message: string, kode: string) {
    return new ServiceUnavailableException({ message, kode });
  }
}
