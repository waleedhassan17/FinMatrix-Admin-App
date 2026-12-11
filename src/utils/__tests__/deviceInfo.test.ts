import { Platform } from 'react-native';
import { deviceInfo, resetDeviceInfoForTests } from '../deviceInfo';

const setPlatform = (os: string, constants: Record<string, unknown>) => {
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  Object.defineProperty(Platform, 'constants', { value: constants, configurable: true });
  resetDeviceInfoForTests();
};

describe('deviceInfo', () => {
  const original = { os: Platform.OS, constants: (Platform as any).constants };
  afterAll(() => setPlatform(original.os, original.constants));

  it('names an Android phone by its brand and model', () => {
    setPlatform('android', { Brand: 'samsung', Model: 'SM-A515F', Manufacturer: 'samsung' });
    expect(deviceInfo()).toEqual({
      client: 'admin-app',
      version: expect.stringMatching(/^\d+\.\d+\.\d+/),
      platform: 'android',
      brand: 'samsung',
      model: 'SM-A515F',
    });
  });

  it('falls back to the manufacturer when the brand is blank', () => {
    setPlatform('android', { Brand: ' ', Model: 'Pixel 7', Manufacturer: 'Google' });
    expect(deviceInfo()).toMatchObject({ brand: 'Google', model: 'Pixel 7' });
  });

  it('tells an iPad from an iPhone', () => {
    setPlatform('ios', { interfaceIdiom: 'pad' });
    expect(deviceInfo()).toMatchObject({ platform: 'ios', model: 'iPad' });
    setPlatform('ios', { interfaceIdiom: 'phone' });
    expect(deviceInfo()).toMatchObject({ platform: 'ios', model: 'iPhone' });
  });

  it('leaves the web build to its User-Agent', () => {
    setPlatform('web', {});
    expect(deviceInfo()).toEqual({ client: 'admin-app', version: expect.any(String), platform: 'web' });
  });
});
