import { describe, expect, it } from 'vitest'
import { channelKey } from './channel-key.js'
import { CynapseError } from './cli-error.js'

describe('channelKey', () => {
	it('spells the key as subject:<store>:<native id>', () => {
		expect(channelKey({ store: 'gh', nativeId: 'R_kgDOPfmJ6A' })).toBe('subject:gh:R_kgDOPfmJ6A')
	})

	it('keeps colons in the native id, since the store name has none', () => {
		expect(channelKey({ store: 'linear', nativeId: 'a:b' })).toBe('subject:linear:a:b')
	})

	it('keeps the native id as the store spells it, case and all', () => {
		expect(channelKey({ store: 'gh', nativeId: 'I_kwDO' })).not.toBe(channelKey({ store: 'gh', nativeId: 'i_kwdo' }))
	})

	it.each([
		['an empty store', { store: '', nativeId: 'x' }],
		['an uppercase store', { store: 'GH', nativeId: 'x' }],
		['a store with a colon', { store: 'g:h', nativeId: 'x' }],
		['an empty native id', { store: 'gh', nativeId: '' }],
		['a native id with whitespace', { store: 'gh', nativeId: ' x' }],
	])('rejects %s', (_name, subject) => {
		expect(() => channelKey(subject)).toThrow(CynapseError)
	})
})
