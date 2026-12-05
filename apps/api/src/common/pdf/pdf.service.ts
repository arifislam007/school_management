import { Injectable, Logger, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { existsSync } from 'node:fs';
import puppeteer, { type Browser, type PDFOptions } from 'puppeteer-core';
import { esc } from './html';

/** Where to find Chromium: the container's package, or a local Chrome / Edge for development. */
function chromiumPath(): string | undefined {
  const candidates = [
    process.env.PDF_CHROMIUM_PATH,
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  return candidates.find((p) => p && existsSync(p));
}

export interface PdfOptions {
  landscape?: boolean;
  format?: 'A4' | 'Legal';
  /** Small text printed at the bottom of every page, e.g. the school name. */
  footer?: string;
  /** Same margin on every side, e.g. '6mm' (default: 10mm top/bottom, 8mm left/right). */
  margin?: string;
}

const MAX_PARALLEL = 2;

/**
 * HTML → PDF with headless Chromium. Chromium shapes Bangla text correctly, which simple PDF
 * libraries do not. Pages are rendered offline: every network request is blocked, so templates
 * must embed images as data: URLs. One browser is shared and closed after a quiet minute.
 */
@Injectable()
export class PdfService implements OnModuleDestroy {
  private readonly logger = new Logger(PdfService.name);
  private browser?: Promise<Browser>;
  private idleTimer?: NodeJS.Timeout;
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  private async getBrowser(): Promise<Browser> {
    if (!this.browser) {
      const executablePath = chromiumPath();
      if (!executablePath) throw new ServiceUnavailableException('PDF printing is not available on this server (Chromium not found).');
      this.browser = puppeteer
        .launch({
          executablePath,
          headless: true,
          // The container user has no kernel sandbox support; pages are our own HTML with networking blocked.
          args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--font-render-hinting=none'],
        })
        .catch((err) => {
          this.browser = undefined;
          throw err;
        });
    }
    return this.browser;
  }

  private async slot(): Promise<void> {
    if (this.running < MAX_PARALLEL) {
      this.running++;
      return;
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.running++;
  }

  private release(): void {
    this.running--;
    this.waiting.shift()?.();
    if (this.running === 0) {
      clearTimeout(this.idleTimer);
      this.idleTimer = setTimeout(() => void this.close(), 60_000);
    }
  }

  async render(html: string, opts: PdfOptions = {}): Promise<Buffer> {
    await this.slot();
    clearTimeout(this.idleTimer);
    const browser = await this.getBrowser().catch((err) => {
      this.release();
      throw err;
    });
    const page = await browser.newPage();
    try {
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      page.on('request', (req) => (req.url().startsWith('data:') ? req.continue() : req.abort()));
      await page.setContent(html, { waitUntil: 'load', timeout: 60_000 });
      const pdfOpts: PDFOptions = {
        format: opts.format ?? 'A4',
        landscape: opts.landscape ?? false,
        printBackground: true,
        margin: opts.margin
          ? { top: opts.margin, bottom: opts.margin, left: opts.margin, right: opts.margin }
          : { top: '10mm', bottom: opts.footer ? '14mm' : '10mm', left: '8mm', right: '8mm' },
        displayHeaderFooter: Boolean(opts.footer),
        headerTemplate: '<span></span>',
        footerTemplate: opts.footer
          ? `<div style="font-size:7px;width:100%;padding:0 8mm;color:#666;display:flex;justify-content:space-between;font-family:sans-serif"><span>${esc(opts.footer)}</span><span>Page <span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`
          : undefined,
        timeout: 120_000,
      };
      return Buffer.from(await page.pdf(pdfOpts));
    } finally {
      await page.close().catch(() => undefined);
      this.release();
    }
  }

  private async close(): Promise<void> {
    const b = this.browser;
    this.browser = undefined;
    if (b) await (await b.catch(() => undefined))?.close().catch((err) => this.logger.warn({ err }, 'Closing Chromium failed'));
  }

  async onModuleDestroy(): Promise<void> {
    clearTimeout(this.idleTimer);
    await this.close();
  }
}
