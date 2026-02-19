import { parseSteamMarketRenderPayload } from '../main/helpers/classes/steam/pricing';

describe('steam market pricing fallback parser', () => {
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
});
