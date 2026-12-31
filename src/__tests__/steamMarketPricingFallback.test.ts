import axios from 'axios';
import {
  parseSteamMarketRenderPayload,
  pricingEmitter,
  runItems,
} from '../main/helpers/classes/steam/pricing';

jest.mock('axios');

const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('steam market pricing fallback parser', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    pricingEmitter.removeAllListeners('result');
  });

  it('uses lowest converted listing price and captures icon url', () => {
    const payload = {
      listinginfo: {
        a: { converted_price: 229 },
        b: { converted_price: 199 },
      },
      assets: {
        '730': {
          '2': {
            x: { icon_url: 'steam-icon-hash' },
          },
        },
      },
    };

    expect(parseSteamMarketRenderPayload(payload)).toEqual({
      steamPrice: 1.99,
      iconUrl: 'steam-icon-hash',
    });
  });

  it('returns empty fallback when payload is invalid', () => {
    expect(parseSteamMarketRenderPayload(null)).toEqual({
      steamPrice: 0,
      iconUrl: '',
    });
  });

  it('keeps pricing object when fallback request receives 429', async () => {
    mockedAxios.get.mockRejectedValueOnce({ response: { status: 429 } });
    const item = {
      item_name: 'FAMAS | Half Sleeve',
      item_wear_name: 'Factory New',
      item_moveable: true,
    };
    const runner = Object.create(runItems.prototype);
    runner.prices = {};

    const pricedItem = await runner.makeSinglerequest(item);

    expect(pricedItem.pricing).toEqual({
      buff163: 0,
      steam_listing: 0,
      skinport: 0,
      bitskins: 0,
    });
  });

  it('emits result only after async pricing assignment completes', async () => {
    mockedAxios.get.mockRejectedValue({ response: { status: 429 } });
    const item = {
      item_id: '1',
      item_name: 'FAMAS | Half Sleeve',
      item_wear_name: 'Factory New',
      item_moveable: true,
    };
    const runner = Object.create(runItems.prototype);
    runner.prices = {};

    const emittedRows = new Promise<any[]>((resolve) => {
      pricingEmitter.once('result', (rows) => resolve(rows));
    });

    await runner.handleItem([item]);
    const rows = await emittedRows;

    expect(rows[0].pricing).toEqual({
      buff163: 0,
      steam_listing: 0,
      skinport: 0,
      bitskins: 0,
    });
  });
});
