/** Runs the command from source in a process of its own, as two agents would. */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const CLI = fileURLToPath(new URL('../cli.ts', import.meta.url))

export interface Run {
	code: number | null
	out: string
}

export function runCli(args: string[], env: NodeJS.ProcessEnv = {}): Promise<Run> {
	return new Promise((resolve, reject) => {
		const child = spawn(process.execPath, ['--import', 'tsx', CLI, ...args], {
			env: { ...process.env, ...env },
			stdio: ['ignore', 'pipe', 'pipe'],
		})
		let out = ''
		let err = ''
		child.stdout.on('data', (chunk) => {
			out += chunk
		})
		child.stderr.on('data', (chunk) => {
			err += chunk
		})
		child.on('error', reject)
		child.on('close', (code) => resolve({ code, out: (out || err).trim() }))
	})
}
