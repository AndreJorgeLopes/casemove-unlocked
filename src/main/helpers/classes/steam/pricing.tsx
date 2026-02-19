import { getValue, setValue } from './settings';
import axios from 'axios';
import EventEmitter from 'events';
import dotenv from 'dotenv';
dotenv.config();

class MyEmitter extends EventEmitter {}
export const pricingEmitter = new MyEmitter();

const PRICE_PLACEHOLDER_THRESHOLD = Number.MAX_VALUE / 1024;
const MAX_REASONABLE_MARKET_PRICE = 10000000;
const STEAM_MARKET_APP_ID = 730;
const STEAM_MARKET_429_COOLDOWN_MS = 60 * 1000;
const steamMarketFallbackCache = new Map();
const steamMarketFallbackCooldown = new Map();

function getDefaultPricing() {
  return {
    buff163: 0,
    steam_listing: 0,
    skinport: 0,
    bitskins: 0,
  };
}

function encodeMarketHashName(name) {
  return encodeURIComponent(name || '').replace(/%20/g, '+');
}

function getErrorStatusCode(error) {
  if (typeof error !== 'object' || error == null || !('response' in error)) {
    return undefined;
  }

  const response = error.response;
  if (
    typeof response !== 'object' ||
    response == null ||
    !('status' in response)
  ) {
    return undefined;
  }

  const status = response.status;
  return typeof status === 'number' ? status : undefined;
}

export function parseSteamMarketRenderPayload(payload) {
  if (typeof payload !== 'object' || payload == null) {
    return { steamPrice: 0, iconUrl: '' };
  }

  let steamPrice = 0;
  const listingInfo = payload?.listinginfo || {};
  for (const listing of Object.values(listingInfo)) {
    const convertedPrice =
      typeof listing === 'object' && listing != null
        ? listing['converted_price']
        : undefined;
    if (typeof convertedPrice !== 'number' || convertedPrice <= 0) {
      continue;
    }

    const normalizedPrice = normalizeProviderPrice(convertedPrice / 100);
    if (
      normalizedPrice > 0 &&
      (steamPrice == 0 || normalizedPrice < steamPrice)
    ) {
      steamPrice = normalizedPrice;
    }
  }

  let iconUrl = '';
  const assets = payload?.assets?.[String(STEAM_MARKET_APP_ID)]?.['2'];
  if (typeof assets === 'object' && assets != null) {
    const firstAsset = Object.values(assets)[0];
    if (
      typeof firstAsset === 'object' &&
      firstAsset != null &&
      typeof firstAsset['icon_url'] === 'string'
    ) {
      iconUrl = firstAsset['icon_url'];
    }
  }

  return { steamPrice, iconUrl };
}

async function fetchSteamMarketFallback(itemNamePricing) {
  if (steamMarketFallbackCache.has(itemNamePricing)) {
    return steamMarketFallbackCache.get(itemNamePricing);
  }

  const cooldownUntil = steamMarketFallbackCooldown.get(itemNamePricing) || 0;
  if (Date.now() < cooldownUntil) {
    console.log(
      '[pricing:fallback] cool down active, skipping market request',
      itemNamePricing,
    );
    return { steamPrice: 0, iconUrl: '' };
  }

  const encodedName = encodeMarketHashName(itemNamePricing);
  const url =
    `https://steamcommunity.com/market/listings/${STEAM_MARKET_APP_ID}/${encodedName}` +
    '/render/?query=&start=0&count=10&currency=1&norender=1';

  try {
    const response = await axios.get(url, {
      timeout: 7000,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
      },
    });
    const fallbackResult = parseSteamMarketRenderPayload(response?.data);
    if (fallbackResult.steamPrice > 0 || fallbackResult.iconUrl !== '') {
      steamMarketFallbackCache.set(itemNamePricing, fallbackResult);
    } else {
      console.log(
        '[pricing:fallback] market payload had no usable price/icon',
        itemNamePricing,
      );
    }
    return fallbackResult;
  } catch (error) {
    const errorStatusCode = getErrorStatusCode(error);
    console.log(
      '[pricing:fallback] market request failed',
      itemNamePricing,
      'status=',
      errorStatusCode,
    );
    if (errorStatusCode === 429) {
      steamMarketFallbackCooldown.set(
        itemNamePricing,
        Date.now() + STEAM_MARKET_429_COOLDOWN_MS,
      );
      console.log(
        '[pricing:fallback] applying 429 cool down',
        itemNamePricing,
        `for ${STEAM_MARKET_429_COOLDOWN_MS}ms`,
      );
    }
    return { steamPrice: 0, iconUrl: '' };
  }
}

function normalizeProviderPrice(value) {
  let parsedValue = value;
  if (typeof parsedValue === 'string' && parsedValue.trim() !== '') {
    parsedValue = Number(parsedValue);
  }

  if (typeof parsedValue !== 'number' || !Number.isFinite(parsedValue)) {
    return 0;
  }

  if (Math.abs(parsedValue) >= PRICE_PLACEHOLDER_THRESHOLD) {
    return 0;
  }

  if (Math.abs(parsedValue) > MAX_REASONABLE_MARKET_PRICE) {
    return 0;
  }

  return Math.round((parsedValue + Number.EPSILON) * 100) / 100;
}

function hasValidPricingValue(pricingData) {
  if (typeof pricingData !== 'object' || pricingData == null) {
    return false;
  }

  const entries = Object.values(pricingData);
  for (const entry of entries as any[]) {
    const steamCandidates = [
      entry?.steam?.last_24h,
      entry?.steam?.last_7d,
      entry?.steam?.last_30d,
      entry?.steam?.last_90d,
    ];

    const providerCandidates = [
      ...steamCandidates,
      entry?.skinport?.starting_at,
      entry?.buff163?.starting_at?.price,
    ];

    const hasValid = providerCandidates.some(
      (candidate) => normalizeProviderPrice(candidate) > 0,
    );
    if (hasValid) {
      return true;
    }
  }

  return false;
}

// Get latest prices, if fail use backup

export async function getPricesBackup(cas) {
  const pricesBackup = require('./backup/prices.json');
  cas.setPricing(pricesBackup);
}
export async function getPrices(cas) {
  const url = 'https://cdn.skinledger.com/casemove/prices.json';
  axios
    .get(url)
    .then(function (response) {
      console.log(
        'prices, response',
        typeof response === 'object',
        response !== null,
      );
      if (typeof response === 'object' && response !== null) {
        if (hasValidPricingValue(response.data)) {
          cas.setPricing(response.data, 'normal');
        } else {
          console.log('Invalid CDN pricing payload, using backup');
          getPricesBackup(cas);
        }
      } else {
        getPricesBackup(cas);
      }
    })
    .catch(function (error) {
      console.log('Error prices', error);
      getPricesBackup(cas);
    });
}

export const currencyCodes = {
  1: 'USD',
  2: 'GBP',
  3: 'EUR',
  4: 'CHF',
  5: 'RUB',
  6: 'PLN',
  7: 'BRL',
  8: 'JPY',
  9: 'NOK',
  10: 'IDR',
  11: 'MYR',
  12: 'PHP',
  13: 'SGD',
  14: 'THB',
  15: 'VND',
  16: 'KRW',
  17: 'TRY',
  18: 'UAH',
  19: 'MXN',
  20: 'CAD',
  21: 'AUD',
  22: 'NZD',
  23: 'CNY',
  24: 'INR',
  25: 'CLP',
  26: 'PEN',
  27: 'COP',
  28: 'ZAR',
  29: 'HKD',
  30: 'TWD',
  31: 'SAR',
  32: 'AED',
  33: 'SEK',
  34: 'ARS',
  35: 'ILS',
  36: 'BYN',
  37: 'KZT',
  38: 'KWD',
  39: 'QAR',
  40: 'CRC',
  41: 'UYU',
  42: 'BGN',
  43: 'HRK',
  44: 'CZK',
  45: 'DKK',
  46: 'HUF',
  47: 'RON',
};

// import { DOMParser } from 'xmldom'
// RUN PROGRAMS
export class runItems {
  steamUser;
  seenItems;
  packageToSend;
  header;
  currency;
  headers;
  prices;

  constructor(steamUser) {
    this.steamUser = steamUser;
    this.seenItems = {};
    this.packageToSend = {};
    getPrices(this);
    getValue('pricing.currency').then((returnValue) => {
      if (returnValue == undefined) {
        setValue('pricing.currency', currencyCodes[steamUser.wallet.currency]);
      }
    });
  }
  async setPricing(pricingData, commandFrom) {
    console.log('pricingSet', commandFrom);
    this.prices = pricingData;
  }
  async makeSinglerequest(itemRow) {
    try {
      const baseName = itemRow.item_name.replaceAll(
        '(Holo/Foil)',
        '(Holo-Foil)',
      );
      const hasWear =
        itemRow.item_wear_name !== undefined && itemRow.item_wear_name !== '';
      let itemNamePricing = hasWear
        ? baseName + ' (' + itemRow.item_wear_name + ')'
        : baseName;
      const allPrices =
        typeof this.prices === 'object' && this.prices != null
          ? this.prices
          : {};

      if (!allPrices[itemNamePricing] && allPrices[baseName]) {
        itemNamePricing = baseName;
      }

      if (allPrices[itemNamePricing] !== undefined) {
        const buffPrice = normalizeProviderPrice(
          allPrices[itemNamePricing]?.buff163?.starting_at?.price,
        );
        const skinportPrice = normalizeProviderPrice(
          allPrices[itemNamePricing]?.skinport?.starting_at,
        );

        const steamCandidates = [
          allPrices[itemNamePricing]?.steam?.last_24h,
          allPrices[itemNamePricing]?.steam?.last_7d,
          allPrices[itemNamePricing]?.steam?.last_30d,
          allPrices[itemNamePricing]?.steam?.last_90d,
        ];
        let steamPrice = 0;
        steamCandidates.some((candidate) => {
          const normalized = normalizeProviderPrice(candidate);
          if (normalized > 0) {
            steamPrice = normalized;
            return true;
          }

          return false;
        });

        const pricingDict = {
          buff163: buffPrice,
          steam_listing: steamPrice,
          skinport: skinportPrice,
          bitskins: 0,
        };
        if (
          normalizeProviderPrice(allPrices[itemNamePricing]?.steam?.last_7d) ===
            0 &&
          buffPrice > 2000
        ) {
          pricingDict.steam_listing = normalizeProviderPrice(buffPrice * 0.8);
        }
        if (pricingDict.steam_listing <= 0) {
          const fallbackResult =
            await fetchSteamMarketFallback(itemNamePricing);
          if (fallbackResult.steamPrice > 0) {
            pricingDict.steam_listing = fallbackResult.steamPrice;
          } else {
            console.log(
              '[pricing:item] missing steam listing after fallback',
              itemNamePricing,
            );
          }
        }

        itemRow['pricing'] = pricingDict;
        return itemRow;
      }

      const fallbackResult = await fetchSteamMarketFallback(itemNamePricing);
      const pricingDict = getDefaultPricing();
      pricingDict.steam_listing = fallbackResult.steamPrice;
      if (pricingDict.steam_listing <= 0) {
        console.log(
          '[pricing:item] no base or fallback market price found',
          itemNamePricing,
        );
      }
      itemRow['pricing'] = pricingDict;
      return itemRow;
    } catch (error) {
      console.log(
        '[pricing:item] makeSinglerequest failed',
        itemRow?.item_name,
        error,
      );
      itemRow['pricing'] = getDefaultPricing();
      return itemRow;
    }
  }
  async handleItem(itemRow) {
    const returnRows = await Promise.all(
      itemRow.map(async (element) => {
        if (element.item_name !== undefined && element.item_moveable == true) {
          return this.makeSinglerequest(element);
        }
        return element;
      }),
    );
    pricingEmitter.emit('result', returnRows);
  }

  async handleTradeUp(itemRow) {
    const returnRows = await Promise.all(
      itemRow.map(async (element) => this.makeSinglerequest(element)),
    );
    pricingEmitter.emit('result', returnRows);
  }
}
