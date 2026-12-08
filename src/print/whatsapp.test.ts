import { describe, expect, it } from 'vitest';
import { guestMessage, whatsAppNumber } from './whatsapp';

describe('whatsAppNumber', () => {
  it('adds 91 to a ten-digit Indian mobile', () => {
    expect(whatsAppNumber('9822934403')).toBe('919822934403');
    expect(whatsAppNumber('98229 34403')).toBe('919822934403');
  });
  it('accepts +91, 0091 and a leading 0', () => {
    expect(whatsAppNumber('+91 98229-34403')).toBe('919822934403');
    expect(whatsAppNumber('00919822934403')).toBe('919822934403');
    expect(whatsAppNumber('09822934403')).toBe('919822934403');
  });
  it('rejects what cannot be a mobile', () => {
    expect(whatsAppNumber('')).toBeNull();
    expect(whatsAppNumber('12345')).toBeNull();
    expect(whatsAppNumber('0253123456')).toBeNull();
  });
});

describe('guestMessage', () => {
  it('uses the first name and the hotel name', () => {
    expect(guestMessage('bill', 'Abhijeet Wagh', 'Hotel Mauli')).toBe('Namaste Abhijeet, thank you for staying at Hotel Mauli. Here is your bill.');
  });
});
