import { Test, TestingModule } from '@nestjs/testing';
import { StorefrontOrderingController } from './storefront-ordering.controller';
import { StorefrontOrderingService } from './storefront-ordering.service';

/**
 * Stage 2 controller spec — thin wrapper around the service. The
 * service spec exercises the algorithm in depth; here we just confirm
 * the controller wires parameters correctly.
 */
describe('StorefrontOrderingController', () => {
  let controller: StorefrontOrderingController;
  let service: Record<string, jest.Mock>;

  beforeEach(async () => {
    service = {
      listForSurface: jest.fn().mockResolvedValue([]),
      listEligible: jest.fn().mockResolvedValue([]),
      addProduct: jest.fn().mockResolvedValue({}),
      reorder: jest.fn().mockResolvedValue([]),
      moveProduct: jest.fn().mockResolvedValue([]),
      removeProduct: jest.fn().mockResolvedValue({ surface: 'shop', removed: true }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [StorefrontOrderingController],
      providers: [{ provide: StorefrontOrderingService, useValue: service }],
    }).compile();

    controller = module.get(StorefrontOrderingController);
  });

  it('listForSurface forwards surface', async () => {
    await controller.listForSurface('shop');
    expect(service.listForSurface).toHaveBeenCalledWith('shop');
  });

  it('listEligible forwards surface, search, limit', async () => {
    await controller.listEligible('new-arrivals', 'jeans', '50');
    expect(service.listEligible).toHaveBeenCalledWith('new-arrivals', {
      search: 'jeans',
      limit: 50,
    });
  });

  it('listEligible omits limit when not provided', async () => {
    await controller.listEligible('shop');
    expect(service.listEligible).toHaveBeenCalledWith('shop', {
      search: undefined,
      limit: undefined,
    });
  });

  it('addProduct forwards surface + productId', async () => {
    await controller.addProduct('shop', { productId: 'p-1' });
    expect(service.addProduct).toHaveBeenCalledWith('shop', 'p-1');
  });

  it('reorder forwards surface + orderedProductIds', async () => {
    await controller.reorder('shop', { orderedProductIds: ['p-1', 'p-2'] });
    expect(service.reorder).toHaveBeenCalledWith('shop', ['p-1', 'p-2']);
  });

  it('moveProduct forwards surface + productId + direction', async () => {
    await controller.moveProduct('shop', 'p-1', { direction: 'up' });
    expect(service.moveProduct).toHaveBeenCalledWith('shop', 'p-1', 'up');
  });

  it('removeProduct forwards surface + productId', async () => {
    await controller.removeProduct('shop', 'p-1');
    expect(service.removeProduct).toHaveBeenCalledWith('shop', 'p-1');
  });
});