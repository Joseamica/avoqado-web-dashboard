import { describe, expect, it } from 'vitest'
import { aMilesimas, existencia } from './existencia'

describe('existencia y aMilesimas (hz:5b427945:D4)', () => {
  it.each([
    [4.0005, 4.001],
    [7.0005, 7.001],
    [-4.0005, -4.001],
    [7.3 - 10.1, -2.8],
    [1234.5, 1234.5],
    [-0.0001, 0],
  ])('%s se cuenta como %s, igual que el SERVIDOR (Codex código r3 #1)', (n, da) => expect(aMilesimas(n)).toBe(da))

  it('enseña dos decimales, y tres si pesa al gramo', () => expect([10, 10.004, -3].map(existencia)).toEqual(['10.00', '10.004', '-3.00']))
})
