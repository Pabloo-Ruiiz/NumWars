import { describe, it, expect } from 'vitest'
import { createBoard, MODE, OWNER, setCell } from '../../src/game/board.js'
import {
  TICK_MS,
  cellEnergy,
  currentTick,
  effectiveEnergy,
  materializeCell,
  regenRate,
} from '../../src/game/energy.js'

const START = 1_000_000 // instante de inicio arbitrario, en ms
const END = START + 90_000 // la partida dura 90 segundos

const cell = (owner, energy, lastTick = 0) => ({ owner, energy, lastTick, version: 3 })

describe('currentTick', () => {
  it('hay un tick cada 3 segundos', () => {
    expect(TICK_MS).toBe(3000)
  })

  it('vale 0 al empezar y justo antes del primer tick', () => {
    expect(currentTick(START, START, END)).toBe(0)
    expect(currentTick(START + 2999, START, END)).toBe(0)
  })

  it('avanza 1 cada 3000 ms', () => {
    expect(currentTick(START + 3000, START, END)).toBe(1)
    expect(currentTick(START + 5999, START, END)).toBe(1)
    expect(currentTick(START + 6000, START, END)).toBe(2)
    expect(currentTick(START + 45_500, START, END)).toBe(15)
  })

  it('incluye el tick del segundo 90 y no pasa del final de la partida', () => {
    expect(currentTick(END - 1, START, END)).toBe(29)
    expect(currentTick(END, START, END)).toBe(30)
    expect(currentTick(END + 60_000, START, END)).toBe(30)
  })

  it('vale 0 antes de que empiece la partida', () => {
    expect(currentTick(START - 10_000, START, END)).toBe(0)
  })
})

describe('effectiveEnergy', () => {
  it('suma 1 por cada tick desde lastTick en casillas con dueño', () => {
    expect(effectiveEnergy(cell(OWNER.BLUE, 5, 0), 0)).toBe(5)
    expect(effectiveEnergy(cell(OWNER.BLUE, 5, 0), 1)).toBe(6)
    expect(effectiveEnergy(cell(OWNER.ORANGE, 5, 2), 6)).toBe(9)
  })

  it('no pasa de 15', () => {
    expect(effectiveEnergy(cell(OWNER.BLUE, 14, 0), 1)).toBe(15)
    expect(effectiveEnergy(cell(OWNER.BLUE, 14, 0), 5)).toBe(15)
    expect(effectiveEnergy(cell(OWNER.ORANGE, 15, 0), 30)).toBe(15)
  })

  it('las neutrales no regeneran', () => {
    expect(effectiveEnergy(cell(OWNER.NEUTRAL, 3, 0), 0)).toBe(3)
    expect(effectiveEnergy(cell(OWNER.NEUTRAL, 3, 0), 30)).toBe(3)
  })

  it('un tick anterior a lastTick no resta energía', () => {
    expect(effectiveEnergy(cell(OWNER.BLUE, 7, 10), 4)).toBe(7)
  })

  it('un cambio de dueño empieza a regenerar desde su lastTick', () => {
    // Conquistada en el tick 5 con 2 de energía: en el tick 8 tiene 5.
    expect(effectiveEnergy(cell(OWNER.BLUE, 2, 5), 8)).toBe(5)
  })
})

describe('materializeCell', () => {
  it('fija la energía efectiva y guarda el tick', () => {
    expect(materializeCell(cell(OWNER.BLUE, 5, 2), 6)).toEqual(cell(OWNER.BLUE, 9, 6))
  })

  it('respeta el máximo de 15', () => {
    expect(materializeCell(cell(OWNER.ORANGE, 13, 0), 10)).toEqual(cell(OWNER.ORANGE, 15, 10))
  })

  it('en las neutrales conserva la energía y actualiza el tick', () => {
    expect(materializeCell(cell(OWNER.NEUTRAL, 4, 0), 7)).toEqual(cell(OWNER.NEUTRAL, 4, 7))
  })

  it('nunca hace retroceder lastTick', () => {
    expect(materializeCell(cell(OWNER.BLUE, 7, 10), 4)).toEqual(cell(OWNER.BLUE, 7, 10))
  })

  it('materializar dos veces en el mismo tick no regenera de nuevo', () => {
    const once = materializeCell(cell(OWNER.BLUE, 5, 0), 3)
    expect(materializeCell(once, 3)).toEqual(once)
  })

  it('no muta la casilla original', () => {
    const original = cell(OWNER.BLUE, 5, 0)
    const copy = { ...original }
    materializeCell(original, 4)
    expect(original).toEqual(copy)
  })

  it('lanza RangeError si el tick no es un entero ≥ 0', () => {
    const c = cell(OWNER.BLUE, 5, 0)
    expect(() => materializeCell(c, undefined)).toThrow(RangeError)
    expect(() => materializeCell(c, -1)).toThrow(RangeError)
    expect(() => materializeCell(c, 1.5)).toThrow(RangeError)
  })
})

describe('generadores: recarga de 2 por tick', () => {
  it('effectiveEnergy suma rate × ticks, con máximo 15', () => {
    expect(effectiveEnergy(cell(OWNER.BLUE, 4, 0), 3, 2)).toBe(10)
    expect(effectiveEnergy(cell(OWNER.BLUE, 4, 2), 3, 2)).toBe(6)
    expect(effectiveEnergy(cell(OWNER.BLUE, 12, 0), 2, 2)).toBe(15)
    expect(effectiveEnergy(cell(OWNER.BLUE, 4, 0), 3)).toBe(7) // por defecto, 1 por tick
  })

  it('un generador neutral no se recarga', () => {
    expect(effectiveEnergy(cell(OWNER.NEUTRAL, 3, 0), 10, 2)).toBe(3)
  })

  it('materializeCell usa el ritmo indicado', () => {
    expect(materializeCell(cell(OWNER.ORANGE, 5, 1), 4, 2)).toEqual({
      owner: OWNER.ORANGE,
      energy: 11,
      lastTick: 4,
      version: 3,
    })
  })

  it('regenRate: 2 en los generadores del modo y 1 en el resto', () => {
    const duel = createBoard(MODE.DUEL, () => 0)
    const ffa = createBoard(MODE.FFA, () => 0)
    expect(regenRate(duel, 1, 5)).toBe(2)
    expect(regenRate(duel, 0, 0)).toBe(1)
    expect(regenRate(ffa, 4, 6)).toBe(2)
    expect(regenRate(ffa, 1, 5)).toBe(1)
  })

  it('cellEnergy calcula la energía de una casilla del tablero con su ritmo', () => {
    let board = createBoard(MODE.DUEL, () => 0)
    board = setCell(board, 1, 5, { owner: OWNER.BLUE, energy: 3, lastTick: 0 })
    board = setCell(board, 1, 4, { owner: OWNER.BLUE, energy: 3, lastTick: 0 })
    expect(cellEnergy(board, 1, 5, 4)).toBe(11) // generador: 3 + 2 × 4
    expect(cellEnergy(board, 1, 4, 4)).toBe(7) // normal: 3 + 4
  })
})
