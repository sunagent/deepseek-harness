// Sample workspace: alpha module.
export function parseCommandLine(argv: string[]): Record<string, string> {
  const flags: Record<string, string> = {}
  for (let index = 1; index < argv.length; index++) {
    const token = argv[index]
    if (token.startsWith('--')) {
      const key = token.slice(2)
      flags[key] = argv[index + 1] ?? 'true'
      index++
    }
  }
  return flags
}

export function validateInput(value: unknown): boolean {
  return value !== null && typeof value === 'object'
}
