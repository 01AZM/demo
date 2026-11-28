import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';

export interface UserData {
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
  city?: string;
  state?: string;
  zip?: string;
  country?: string;
  externalId?: string;
  clientIp?: string;
  clientUserAgent?: string;
  fbp?: string;
  fbc?: string;
}

export interface CustomData {
  value: number;
  currency: string;
  content_ids?: string[];
  content_type?: string;
  num_items?: number;
  contents?: Array<{
    id: string;
    quantity: number;
    item_price?: number;
  }>;
}

export interface MetaEventInput {
  eventName: string;
  eventId: string;
  eventSourceUrl: string;
  userData: UserData;
  customData: CustomData;
  testEventCode?: string;
}

const DEFAULT_META_PIXEL_ID = '1169596319085146';
const DEFAULT_CAPI_ACCESS_TOKEN =
  'EAAPsLqBOy4IBTFTjlgZCcyJsPzA64DcTyZBqCZAYIok7oHhqjfVvRfWVJQSpdQ5uKUZAcdW3yer0WGZBwVSHtZAWlDwEFxY8hZCZAq0QkjUIA5voqrpln356rKlIVMCx6jK0yE78QYgNhFHbMZAHwqeRTwNA7D7RsfMHe4oZBNsX4tREq3DGhVGLIF5lfIuL4IFgZDZD';

@Injectable()
export class MetaService {
  private readonly logger = new Logger(MetaService.name);
  private readonly pixelId: string;
  private readonly accessToken: string;
  private readonly defaultTestEventCode: string;
  private readonly apiVersion = 'v21.0';

  constructor(private readonly configService: ConfigService) {
    this.pixelId =
      this.configService.get<string>('META_PIXEL_ID') || DEFAULT_META_PIXEL_ID;
    this.accessToken =
      this.configService.get<string>('META_CONVERSIONS_API_ACCESS_TOKEN') ||
      DEFAULT_CAPI_ACCESS_TOKEN;
    this.defaultTestEventCode =
      this.configService.get<string>('META_TEST_EVENT_CODE') || '';
  }

  /**
   * Hash data using SHA-256 as required by Meta CAPI (trimmed, lowercase)
   */
  private hashData(value: string): string {
    if (!value) return '';
    return crypto
      .createHash('sha256')
      .update(value.trim().toLowerCase())
      .digest('hex');
  }

  /**
   * Normalize phone number according to Meta CAPI specification:
   * E.164 country code without '+' and without leading zero/punctuation (e.g., 8801XXXXXXXXX).
   */
  private normalizePhone(phone: string): string {
    if (!phone) return '';
    const digits = phone.replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('01') && digits.length === 11) {
      return `88${digits}`;
    }
    if (digits.startsWith('8801') && digits.length === 13) {
      return digits;
    }
    return digits.length >= 10 ? digits : '';
  }

  /**
   * Build user_data object with hashed PII and raw client identifiers as required by Meta CAPI.
   * Strict adherence to Meta Event Match Quality (EMQ) requirements:
   * - em, ph, fn, ln, ct, st, zp, country, external_id are SHA-256 hashed.
   * - client_ip_address, client_user_agent, fbp, fbc are unhashed strings.
   */
  private buildUserData(userData: UserData): Record<string, unknown> {
    const userDataHashed: Record<string, unknown> = {};

    if (userData.email) {
      userDataHashed.em = [this.hashData(userData.email)];
    }

    if (userData.phone) {
      const normalizedPhone = this.normalizePhone(userData.phone);
      if (normalizedPhone) {
        userDataHashed.ph = [this.hashData(normalizedPhone)];
      }
    }

    if (userData.firstName) {
      userDataHashed.fn = [this.hashData(userData.firstName.toLowerCase().replace(/[^a-z]/g, ''))];
    }

    if (userData.lastName) {
      userDataHashed.ln = [this.hashData(userData.lastName.toLowerCase().replace(/[^a-z]/g, ''))];
    }

    if (userData.city) {
      userDataHashed.ct = [this.hashData(userData.city.toLowerCase().replace(/[^a-z]/g, ''))];
    }

    if (userData.state) {
      userDataHashed.st = [this.hashData(userData.state.toLowerCase().replace(/[^a-z]/g, ''))];
    }

    if (userData.zip) {
      userDataHashed.zp = [this.hashData(userData.zip.trim().toLowerCase())];
    }

    // Country must be two-letter ISO 3166-1 alpha-2 lowercase (e.g., 'bd'), SHA-256 hashed
    const rawCountry = (userData.country || 'BD').trim().toLowerCase();
    const iso2Country = rawCountry === 'bangladesh' ? 'bd' : rawCountry.slice(0, 2);
    userDataHashed.country = [this.hashData(iso2Country)];

    if (userData.externalId) {
      const rawExternalId = userData.externalId.trim();
      if (rawExternalId) {
        // Meta CAPI specifies external_id as not hashed (plaintext array matching pixel external_id)
        userDataHashed.external_id = [rawExternalId];
      }
    }

    // Direct browser match parameters (NEVER hashed, string format as required by Meta)
    if (userData.clientIp) {
      userDataHashed.client_ip_address = userData.clientIp;
    }

    if (userData.clientUserAgent) {
      userDataHashed.client_user_agent = userData.clientUserAgent;
    }

    if (userData.fbp) {
      userDataHashed.fbp = userData.fbp;
    }

    if (userData.fbc) {
      userDataHashed.fbc = userData.fbc;
    }

    return userDataHashed;
  }

  /**
   * Send an event to Meta Conversions API using native fetch
   */
  async sendEvent(input: MetaEventInput): Promise<boolean> {
    // Skip if not configured
    if (!this.pixelId || !this.accessToken) {
      this.logger.warn('Meta CAPI not configured - skipping event');
      return false;
    }

    try {
      const url = `https://graph.facebook.com/${this.apiVersion}/${this.pixelId}/events?access_token=${this.accessToken}`;

      const eventTime = Math.floor(Date.now() / 1000);
      const testCode = input.testEventCode || this.defaultTestEventCode || undefined;

      const payload: Record<string, unknown> = {
        data: [
          {
            event_name: input.eventName,
            event_time: eventTime,
            action_source: 'website',
            event_id: input.eventId,
            event_source_url: input.eventSourceUrl,
            user_data: this.buildUserData(input.userData),
            attribution_data: {
              attribution_share: 0.3,
            },
            custom_data: input.customData,
            original_event_data: {
              event_name: input.eventName,
              event_time: eventTime,
            },
          },
        ],
      };

      if (testCode) {
        payload.test_event_code = testCode;
      }

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const responseData = await response.json();

      if (response.ok && responseData?.events_received) {
        this.logger.log(
          `Meta CAPI event sent successfully: ${input.eventName} (event_id: ${input.eventId})`,
        );
        return true;
      }

      this.logger.warn(`Meta CAPI response: ${JSON.stringify(responseData)}`);
      return false;
    } catch (error) {
      this.logger.error(`Meta CAPI error: ${error}`);
      return false;
    }
  }

  /**
   * Send Purchase event (most important for conversion tracking)
   */
  async sendPurchaseEvent(
    orderId: string,
    _orderNumber: string,
    value: number,
    currency: string,
    items: Array<{ productId: string; quantity: number }>,
    customerData: UserData,
    eventSourceUrl: string,
  ): Promise<boolean> {
    const eventId = `purchase_${orderId}`;

    return this.sendEvent({
      eventName: 'Purchase',
      eventId,
      eventSourceUrl,
      userData: customerData,
      customData: {
        value,
        currency,
        content_ids: items.map((item) => item.productId),
        content_type: 'product',
        num_items: items.reduce((sum, item) => sum + item.quantity, 0),
        contents: items.map((item) => ({
          id: item.productId,
          quantity: item.quantity,
        })),
      },
    });
  }

  /**
   * Check if Meta CAPI is configured
   */
  isConfigured(): boolean {
    return Boolean(this.pixelId && this.accessToken);
  }
}
