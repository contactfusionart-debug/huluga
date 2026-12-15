import { describe, it, expect } from 'vitest';
import { convertToCSV } from './exportUtils';

describe('convertToCSV', () => {
  it('returns empty string for empty input', () => {
    expect(convertToCSV([])).toBe('');
  });

  it('escapes quotes and preserves plain negative numbers', () => {
    const csv = convertToCSV([
      { Name: 'Juan "Jr." Cruz', Balance: -1250.5, Notes: 'Regular payment' },
    ]);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('"Name","Balance","Notes"');
    expect(lines[1]).toBe('"Juan ""Jr."" Cruz","-1250.5","Regular payment"');
  });

  it('neutralizes spreadsheet formula injection prefixes', () => {
    const csv = convertToCSV([
      {
        FormulaEq: '=CMD|calc',
        FormulaPlus: '+SUM(A1:A2)',
        FormulaAt: '@SUM(1,2)',
        FormulaMinusExpr: '-1+1',
      },
    ]);
    const [, dataRow] = csv.split('\r\n');
    expect(dataRow).toBe('"\'=CMD|calc","\'+SUM(A1:A2)","\'@SUM(1,2)","\'-1+1"');
  });
});
