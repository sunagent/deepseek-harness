// Temporary smoke: the shipped .agents/skills entries are discoverable through
// customSkillDirs as the standard preset configures it (cwd has no .git).
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import * as SkillFileSystem from '../src/index.ts'

let root: string | undefined
afterAll(async () => {
  if (root !== undefined) await rm(root, { recursive: true, force: true })
})

describe('shipped task skills via customSkillDirs', () => {
  it('discovers dsh-task-workflows and dsh-repair-rules from the repository .agents/skills', async () => {
    root = await mkdtemp(join(tmpdir(), 'skill-shipped-'))
    const ctx = new Context()
    await ctx.plugin(SkillRegistry)
    await ctx.plugin(SkillFileSystem, {
      dshHome: join(root, '.dsh'),
      agentsHome: join(root, '.agents'),
      watch: false,
      customSkillDirs: ['F:/deepseek/deepseek-harness/.agents/skills'],
    })
    const skills = await ctx.skills.list({ cwd: root })
    const names = skills.map(skill => skill.name)
    expect(names).toContain('dsh-task-workflows')
    expect(names).toContain('dsh-repair-rules')
    const repair = await ctx.skills.get('dsh-repair-rules')
    expect(repair?.content).toContain('Never repeat the same')
    const workflows = await ctx.skills.get('dsh-task-workflows')
    expect(workflows?.content).toContain('Bug-fix')
  }, 30_000)
})
