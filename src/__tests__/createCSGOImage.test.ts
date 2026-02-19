import { createCSGOImage } from '../renderer/functionsClasses/createCSGOImage';

describe('createCSGOImage', () => {
  it('builds image URLs against the active item image CDN', () => {
    expect(
      createCSGOImage('econ/default_generated/weapon_mac10_mac10_ozaki_light'),
    ).toBe(
      'https://images.skinledger.com/counterstrike/econ/default_generated/weapon_mac10_mac10_ozaki_light.png',
    );
  });

  it('normalizes leading slashes in item paths', () => {
    expect(
      createCSGOImage('/econ/default_generated/weapon_ak47_ak47_redline_light'),
    ).toBe(
      'https://images.skinledger.com/counterstrike/econ/default_generated/weapon_ak47_ak47_redline_light.png',
    );
  });

  it('returns a valid URL when path is missing', () => {
    expect(createCSGOImage(undefined)).toBe(
      'https://images.skinledger.com/counterstrike/.png',
    );
  });
});
