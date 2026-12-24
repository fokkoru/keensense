import { describe, it, expect } from 'vitest';
import { classifyText, splitStockNote } from './availability';

describe('classifyText', () => {
  it.each([
    ['Currently unavailable.', 'out_of_stock'],
    ['Actuellement indisponible.', 'out_of_stock'],
    ['En rupture de stock', 'out_of_stock'],
    ['Plus en stock', 'out_of_stock'],
    ['Derzeit nicht verfügbar.', 'out_of_stock'],
    ['Nicht auf Lager', 'out_of_stock'],
    ['No disponible por el momento.', 'out_of_stock'],
    ['Non disponibile.', 'out_of_stock'],
    ['Niet op voorraad', 'out_of_stock'],
    ['Produkt niedostępny', 'out_of_stock'],
    ['Slut i lager', 'out_of_stock'],
    ['oos', 'out_of_stock'],
    ['En stock, expédié sous 24 h', 'in_stock'],
    ['En stock : 0', 'unknown'],
    ['Auf Lager ab 12.03.', 'unknown'],
    ['Not in stock', 'out_of_stock'],
    ['No longer in stock', 'out_of_stock'],
    ['Not currently available', 'out_of_stock'],
    ["This item isn't available", 'out_of_stock'],
    ['In stock: 0', 'out_of_stock'],
    ['0 in stock', 'out_of_stock'],
    ['In stock: 10', 'in_stock'],
    ['10 in stock', 'in_stock'],
    ['Only 2 left', 'in_stock'],
    ['Low stock', 'in_stock'],
    ['Auf Lager', 'in_stock'],
    ['Op voorraad', 'in_stock'],
    ['In stock. Ships in 2 days', 'in_stock'],
    ['Ships in 2-3 weeks', 'back_order'],
    ['Ships in 2 to 3 weeks', 'back_order'],
    ['Ships in 2 business weeks', 'back_order'],
    ['Ships in 10 business days', 'in_stock'],
    ['Ships in 24 hours', 'in_stock'],
    ['Ships in 2 boxes', 'unknown'],
    ['Ships in 2 days when back in stock', 'back_order'],
    ['In stock. Ships in 2 days. Email me when available', 'in_stock'],
    ['In stock. Ships in 2 weeks', 'in_stock'],
    ['Back in stock', 'in_stock'],
    ['Back in stock soon', 'unknown'],
    ['Will be in stock on 5 May', 'unknown'],
    ['Expected in stock: 5 May', 'unknown'],
    ['Notify me when back in stock', 'unknown'],
    ['Email me when available', 'unknown'],
    ['Not yet available', 'unknown'],
    ['Available soon', 'unknown'],
    ['Available from 5 May', 'unknown'],
    ['Available from $20', 'unknown'],
    ['Available now', 'in_stock'],
    ['Discontinued, last ones in stock', 'discontinued'],
    ['Free returns', 'unknown'],
    ['Almost sold out', 'in_stock'],
    ['Bientôt en rupture de stock', 'in_stock'],
    ['Fast ausverkauft', 'in_stock'],
    ['Size M is sold out. Other sizes almost sold out', 'out_of_stock'],
    ['Fast outdoor delivery', 'unknown'],
    ['Ej i lager', 'unknown'],
    ['Pas encore en stock', 'unknown'],
    ['Não está em estoque', 'unknown'],
    ['Bald wieder auf Lager', 'unknown'],
    ['Chicken Stock 32 oz', 'unknown'],
  ])('reads %j as %s', (text, status) => {
    expect(classifyText(text)).toBe(status);
  });
});

describe('splitStockNote', () => {
  it.each([
    ['M - Sold out', 'M', 'out_of_stock'],
    ['M (Out of stock)', 'M', 'out_of_stock'],
    ['M – Rupture de stock', 'M', 'out_of_stock'],
    ['M Sold out', 'M', 'out_of_stock'],
    ['M - OOS', 'M', 'out_of_stock'],
    ['M - Not in stock', 'M', 'out_of_stock'],
    ['M - Currently unavailable', 'M', 'out_of_stock'],
    ['M - Temporarily out of stock', 'M', 'out_of_stock'],
    ['30 - 32 sold out', '30 - 32', 'out_of_stock'],
    ['M - Only 2 left', 'M', 'in_stock'],
    ['M - Almost sold out', 'M', 'in_stock'],
    ['M (10 in stock)', 'M', 'in_stock'],
    ['M - 10 in stock', 'M', 'in_stock'],
    ['42 in stock', '42', 'in_stock'],
    ['M - Pre-order', 'M', 'back_order'],
    ['M (Available)', 'M', 'in_stock'],
    ['M - Discontinued.', 'M', 'discontinued'],
    ['M - Not available online', 'M', 'out_of_stock'],
    ['Blue - Available Light - Sold out', 'Blue - Available Light', 'out_of_stock'],
  ])('splits "%s"', (label, value, stock) => {
    expect(splitStockNote(label)).toEqual({ value, stock });
  });

  it.each([
    '30 - 32',
    'Blue (Navy)',
    'M',
    'Blue - Available Light',
    'Black - Discontinued Edition',
    'Pre-Order Bonus Edition',
  ])('keeps "%s" whole', (label) => {
    expect(splitStockNote(label)).toEqual({ value: label, stock: 'unknown' });
  });

  it('keeps a label that is only a note', () => {
    expect(splitStockNote('Sold out')).toEqual({ value: 'Sold out', stock: 'out_of_stock' });
  });
});
