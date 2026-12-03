#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

/** @type {readonly string[]} */
export const COMMIT_TYPES = [
  'feat',
  'fix',
  'docs',
  'style',
  'styles',
  'refactor',
  'test',
  'chore',
  'perf',
  'build',
  'ci',
  'revert',
]

export const MAX_COMMIT_MESSAGE_LENGTH = 200

const subjectPattern = new RegExp(
  `^(${COMMIT_TYPES.join('|')}): (.+)$`,
)

/**
 * @param {string} raw
 * @returns {string}
 */
export function readCommitSubject(raw) {
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    return trimmed
  }
  return ''
}

/**
 * @param {string} subject
 * @returns {string | null} error message, or null if valid
 */
export function validateCommitMessage(subject) {
  if (!subject) {
    return '提交说明不能为空（首行须为 type: 描述）。'
  }

  const match = subject.match(subjectPattern)
  if (!match) {
    return `格式须为 type: 描述（不含方括号）；type 可选：${COMMIT_TYPES.join(', ')}。`
  }

  const body = match[2].trim()
  if (!body) {
    return '冒号后的描述不能为空。'
  }
  if (body.length > MAX_COMMIT_MESSAGE_LENGTH) {
    return `描述最长 ${MAX_COMMIT_MESSAGE_LENGTH} 个字符（当前 ${body.length}）。`
  }

  return null
}

/**
 * @param {string} commitMsgPath
 * @returns {string | null}
 */
export function validateCommitMessageFile(commitMsgPath) {
  const raw = fs.readFileSync(commitMsgPath, 'utf8')
  return validateCommitMessage(readCommitSubject(raw))
}

function runCli() {
  const commitMsgPath = process.argv[2]
  if (!commitMsgPath) {
    console.error('verify-commit-message: 缺少提交信息文件路径。')
    process.exit(1)
  }

  const error = validateCommitMessageFile(commitMsgPath)
  if (error) {
    console.error(`提交信息不符合规范：${error}`)
    console.error('示例：feat: 新增系统托盘最小化行为')
    process.exit(1)
  }
}

const executedDirectly =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))

if (executedDirectly) {
  runCli()
}