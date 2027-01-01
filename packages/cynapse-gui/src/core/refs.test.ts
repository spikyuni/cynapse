import { describe, expect, it } from 'vitest'
import { linkRef, splitRefs } from './refs.ts'

describe('linkRef', () => {
	it('links a GitHub issue or PR shorthand', () => {
		expect(linkRef('gh:spikyuni/cynapse#12')).toEqual({
			text: 'gh:spikyuni/cynapse#12',
			href: 'https://github.com/spikyuni/cynapse/issues/12',
			external: true,
		})
	})

	it('links a GitHub repo shorthand', () => {
		expect(linkRef('gh:spikyuni/cynapse').href).toBe('https://github.com/spikyuni/cynapse')
	})

	it('links GitHub commits and branches', () => {
		expect(linkRef('gh:cyberuni/cyber-truss@a1b2c3d').href).toBe(
			'https://github.com/cyberuni/cyber-truss/commit/a1b2c3d',
		)
		expect(linkRef('gh:cyberuni/cyber-truss:fix/pagination').href).toBe(
			'https://github.com/cyberuni/cyber-truss/tree/fix/pagination',
		)
	})

	it('links npm, Asana, and plain URLs', () => {
		expect(linkRef('npm:cynapse').href).toBe('https://www.npmjs.com/package/cynapse')
		expect(linkRef('asana:12345').href).toBe('https://app.asana.com/0/0/12345')
		expect(linkRef('https://example.com/x').href).toBe('https://example.com/x')
	})

	it('deep-links an entry shorthand inside the GUI', () => {
		expect(linkRef('7f3k9m2q/1042')).toEqual({ text: '#1042', href: '/e/7f3k9m2q/1042', external: false })
	})

	it('leaves an unknown shorthand as text', () => {
		expect(linkRef('jira:ABC-1')).toEqual({ text: 'jira:ABC-1' })
	})
})

describe('splitRefs', () => {
	it('finds shorthands inside prose', () => {
		expect(splitRefs('Merged in gh:spikyuni/cynapse#34, see 7f3k9m2q/1042.')).toEqual([
			'Merged in ',
			{ text: 'gh:spikyuni/cynapse#34', href: 'https://github.com/spikyuni/cynapse/issues/34', external: true },
			', see ',
			{ text: '#1042', href: '/e/7f3k9m2q/1042', external: false },
			'.',
		])
	})
})
