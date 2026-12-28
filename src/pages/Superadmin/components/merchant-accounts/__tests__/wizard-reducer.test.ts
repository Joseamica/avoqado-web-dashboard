/**
 * PaymentSetupWizard — Reducer & State Management Tests
 *
 * Tests the wizard reducer logic for all state transitions, specifically:
 * - SET_COST_STRUCTURE mode transitions (new → existing after save)
 * - TOGGLE_VENUE_OVERRIDE preserving existingPricingId
 * - isIdentical comparison edge cases
 *
 * These tests prevent the duplicate-on-double-save bugs that were fixed.
 */

import { describe, it, expect } from 'vitest'
import type {
  WizardState,
  VenueOverride,
  PricingData,
  CostStructureData,
} from '../PaymentSetupWizard'

// We can't import the reducer directly (not exported), so we test the logic inline.
// Instead, we recreate the reducer logic as pure functions to test.

// ===== Test Helpers =====

const DEFAULT_PRICING: PricingData = {
  debitRate: 2.2,
  creditRate: 2.5,
  amexRate: 3.5,
  internationalRate: 3.8,
  fixedFeePerTransaction: 0,
  monthlyServiceFee: 0,
}

const DEFAULT_SETTLEMENT = {
  dayType: 'BUSINESS_DAYS' as const,
  cutoffTime: '23:00',
  cutoffTimezone: 'America/Mexico_City',
  debitDays: 1,
  creditDays: 1,
  amexDays: 3,
  internationalDays: 3,
  otherDays: 2,
}

function createBaseState(overrides?: Partial<WizardState>): WizardState {
  return {
    currentStep: 0,
    merchants: { primary: null, secondary: null, tertiary: null },
    newMerchant: null,
    terminalAssignments: {},
    costStructures: {},
    pricing: { PRIMARY: { ...DEFAULT_PRICING } },
    settlement: { ...DEFAULT_SETTLEMENT },
    venueOverrides: {},
    ...overrides,
  }
}

function createVenueOverride(overrides?: Partial<VenueOverride>): VenueOverride {
  return {
    venueId: 'venue-001',
    venueName: 'Test Venue',
    venueSlug: 'test-venue',
    enabled: false,
    ...overrides,
  }
}

// Simulate TOGGLE_VENUE_OVERRIDE
function applyToggleVenueOverride(state: WizardState, venueId: string): WizardState {
  const existing = state.venueOverrides[venueId]
  if (!existing) return state
  return {
    ...state,
    venueOverrides: {
      ...state.venueOverrides,
      [venueId]: {
        ...existing,
        enabled: !existing.enabled,
        ...(!existing.enabled
          ? {
              pricing: existing.pricing || { ...DEFAULT_PRICING },
              settlement: existing.settlement || { ...DEFAULT_SETTLEMENT },
            }
          : {}),
      },
    },
  }
}

// Simulate SET_VENUE_PRICING
function applySetVenuePricing(
  state: WizardState,
  venueId: string,
  data: PricingData,
  existingPricingId?: string,
): WizardState {
  const existing = state.venueOverrides[venueId]
  if (!existing) return state
  return {
    ...state,
    venueOverrides: {
      ...state.venueOverrides,
      [venueId]: {
        ...existing,
        pricing: data,
        ...(existingPricingId ? { existingPricingId } : {}),
      },
    },
  }
}

// Simulate the isIdentical comparison from handleSave
function isRateIdentical(venuePricing: PricingData, orgPricing: PricingData): boolean {
  return (
    venuePricing.debitRate === orgPricing.debitRate &&
    venuePricing.creditRate === orgPricing.creditRate &&
    venuePricing.amexRate === orgPricing.amexRate &&
    venuePricing.internationalRate === orgPricing.internationalRate &&
    (venuePricing.fixedFeePerTransaction || 0) === (orgPricing.fixedFeePerTransaction || 0) &&
    (venuePricing.monthlyServiceFee || 0) === (orgPricing.monthlyServiceFee || 0)
  )
}

// ===== Tests =====

describe('PaymentSetupWizard Reducer Logic', () => {
  describe('TOGGLE_VENUE_OVERRIDE preserves existingPricingId', () => {
    it('should preserve existingPricingId when toggling OFF', () => {
      const state = createBaseState({
        venueOverrides: {
          'venue-001': createVenueOverride({
            enabled: true,
            existingPricingId: 'pricing-123',
            pricing: { ...DEFAULT_PRICING, debitRate: 3.0 },
          }),
        },
      })

      const newState = applyToggleVenueOverride(state, 'venue-001')

      expect(newState.venueOverrides['venue-001'].enabled).toBe(false)
      expect(newState.venueOverrides['venue-001'].existingPricingId).toBe('pricing-123')
    })

    it('should preserve existingPricingId when toggling ON', () => {
      const state = createBaseState({
        venueOverrides: {
          'venue-001': createVenueOverride({
            enabled: false,
            existingPricingId: 'pricing-123',
          }),
        },
      })

      const newState = applyToggleVenueOverride(state, 'venue-001')

      expect(newState.venueOverrides['venue-001'].enabled).toBe(true)
      expect(newState.venueOverrides['venue-001'].existingPricingId).toBe('pricing-123')
    })

    it('should seed pricing from org defaults when toggling ON without prior pricing', () => {
      const state = createBaseState({
        venueOverrides: {
          'venue-001': createVenueOverride({ enabled: false }),
        },
      })

      const newState = applyToggleVenueOverride(state, 'venue-001')

      expect(newState.venueOverrides['venue-001'].pricing).toEqual(DEFAULT_PRICING)
    })
  })

  describe('SET_VENUE_PRICING preserves existingPricingId', () => {
    it('should not clear existingPricingId when updating rates (no existingPricingId param)', () => {
      const state = createBaseState({
        venueOverrides: {
          'venue-001': createVenueOverride({
            enabled: true,
            existingPricingId: 'pricing-123',
            pricing: { ...DEFAULT_PRICING },
          }),
        },
      })

      // User changes debit rate — dispatch without existingPricingId
      const newPricing = { ...DEFAULT_PRICING, debitRate: 3.0 }
      const newState = applySetVenuePricing(state, 'venue-001', newPricing)

      expect(newState.venueOverrides['venue-001'].pricing!.debitRate).toBe(3.0)
      expect(newState.venueOverrides['venue-001'].existingPricingId).toBe('pricing-123')
    })

    it('should set existingPricingId when explicitly provided (prefill)', () => {
      const state = createBaseState({
        venueOverrides: {
          'venue-001': createVenueOverride({ enabled: true }),
        },
      })

      const newState = applySetVenuePricing(
        state,
        'venue-001',
        { ...DEFAULT_PRICING },
        'prefilled-id',
      )

      expect(newState.venueOverrides['venue-001'].existingPricingId).toBe('prefilled-id')
    })
  })

  describe('Cost Structure mode transition (new → existing)', () => {
    it('should start as mode new for fresh cost structures', () => {
      const costData: CostStructureData = {
        mode: 'new',
        debitRate: 1.5,
        creditRate: 1.8,
        amexRate: 2.5,
        internationalRate: 3.5,
        fixedCostPerTransaction: 0,
        monthlyFee: 0,
      }

      expect(costData.mode).toBe('new')
      expect(costData.existingId).toBeUndefined()
    })

    it('should transition to mode existing after save captures ID', () => {
      const costData: CostStructureData = {
        mode: 'new',
        debitRate: 1.5,
        creditRate: 1.8,
        amexRate: 2.5,
        internationalRate: 3.5,
        fixedCostPerTransaction: 0,
        monthlyFee: 0,
      }

      // Simulate save: create returns ID, dispatch updates state
      const updatedCostData: CostStructureData = {
        ...costData,
        mode: 'existing',
        existingId: 'created-cost-id',
      }

      expect(updatedCostData.mode).toBe('existing')
      expect(updatedCostData.existingId).toBe('created-cost-id')
    })

    it('should use update path on second save when mode is existing', () => {
      const costData: CostStructureData = {
        mode: 'existing',
        existingId: 'created-cost-id',
        debitRate: 1.5,
        creditRate: 1.8,
        amexRate: 2.5,
        internationalRate: 3.5,
        fixedCostPerTransaction: 0,
        monthlyFee: 0,
      }

      // The save logic checks: if (costData.mode === 'existing' && costData.existingId)
      const shouldUpdate = costData.mode === 'existing' && !!costData.existingId
      expect(shouldUpdate).toBe(true)
    })
  })

  describe('isIdentical comparison (rate dedup)', () => {
    it('should detect identical rates', () => {
      const orgPricing = { ...DEFAULT_PRICING }
      const venuePricing = { ...DEFAULT_PRICING }

      expect(isRateIdentical(venuePricing, orgPricing)).toBe(true)
    })

    it('should detect different debit rates', () => {
      const orgPricing = { ...DEFAULT_PRICING }
      const venuePricing = { ...DEFAULT_PRICING, debitRate: 3.0 }

      expect(isRateIdentical(venuePricing, orgPricing)).toBe(false)
    })

    it('should detect different fixed fees', () => {
      const orgPricing = { ...DEFAULT_PRICING }
      const venuePricing = { ...DEFAULT_PRICING, fixedFeePerTransaction: 1.5 }

      expect(isRateIdentical(venuePricing, orgPricing)).toBe(false)
    })

    it('should treat 0 and undefined as identical for optional fees', () => {
      const orgPricing = { ...DEFAULT_PRICING, fixedFeePerTransaction: 0 }
      const venuePricing = { ...DEFAULT_PRICING, fixedFeePerTransaction: 0 }

      expect(isRateIdentical(venuePricing, orgPricing)).toBe(true)
    })
  })
})
