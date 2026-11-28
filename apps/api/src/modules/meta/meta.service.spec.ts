import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { MetaService } from './meta.service';

describe('MetaService', () => {
  let service: MetaService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MetaService,
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) => {
              if (key === 'META_PIXEL_ID') return '1169596319085146';
              if (key === 'META_CONVERSIONS_API_ACCESS_TOKEN') return 'test-token';
              if (key === 'META_TEST_EVENT_CODE') return 'TEST1234';
              return null;
            },
          },
        },
      ],
    }).compile();

    service = module.get<MetaService>(MetaService);
  });

  it('should be defined and configured', () => {
    expect(service).toBeDefined();
    expect(service.isConfigured()).toBe(true);
  });

  it('should format phone numbers without + and include Bangladesh code', () => {
    const normalizePhone = (service as any).normalizePhone.bind(service);
    expect(normalizePhone('01712345678')).toBe('8801712345678');
    expect(normalizePhone('+8801712345678')).toBe('8801712345678');
    expect(normalizePhone('8801712345678')).toBe('8801712345678');
  });

  it('should build hashed and unhashed user_data correctly adhering to Meta EMQ standards', () => {
    const buildUserData = (service as any).buildUserData.bind(service);
    const result = buildUserData({
      email: 'Customer@Example.COM ',
      phone: '01712345678',
      firstName: 'John',
      lastName: 'Doe',
      city: 'Dhaka',
      state: 'Dhaka',
      zip: '1207',
      country: 'Bangladesh',
      externalId: 'user-123',
      clientIp: '103.100.100.1',
      clientUserAgent: 'Mozilla/5.0 Chrome',
      fbp: 'fb.1.123456789.987654321',
      fbc: 'fb.1.123456789.fbclid123',
    });

    // Check hashed arrays
    expect(Array.isArray(result.em)).toBe(true);
    expect(result.em[0]).toHaveLength(64); // SHA-256
    expect(Array.isArray(result.ph)).toBe(true);
    expect(result.ph[0]).toHaveLength(64);
    expect(Array.isArray(result.country)).toBe(true);
    expect(result.country[0]).toHaveLength(64);

    // Check unhashed client context strings
    expect(result.client_ip_address).toBe('103.100.100.1');
    expect(result.client_user_agent).toBe('Mozilla/5.0 Chrome');
    expect(result.fbp).toBe('fb.1.123456789.987654321');
    expect(result.fbc).toBe('fb.1.123456789.fbclid123');
  });
});
