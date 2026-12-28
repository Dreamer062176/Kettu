// Keyboard key name / chord parser for Chromium CDP Input.dispatchKeyEvent.

export interface KeyStroke {
  key: string
  code: string
  windowsVirtualKeyCode: number
  text?: string
  modifiers: number
}

const MODIFIERS: Record<string, number> = {
  alt: 1,
  option: 1,
  control: 2,
  ctrl: 2,
  meta: 4,
  cmd: 4,
  command: 4,
  super: 4,
  shift: 8,
}

const NAMED: Record<string, { code: string; vk: number; text?: string }> = {
  enter: { code: 'Enter', vk: 13, text: '\r' },
  return: { code: 'Enter', vk: 13, text: '\r' },
  tab: { code: 'Tab', vk: 9, text: '\t' },
  escape: { code: 'Escape', vk: 27 },
  esc: { code: 'Escape', vk: 27 },
  backspace: { code: 'Backspace', vk: 8 },
  delete: { code: 'Delete', vk: 46 },
  arrowup: { code: 'ArrowUp', vk: 38 },
  arrowdown: { code: 'ArrowDown', vk: 40 },
  arrowleft: { code: 'ArrowLeft', vk: 37 },
  arrowright: { code: 'ArrowRight', vk: 39 },
  up: { code: 'ArrowUp', vk: 38 },
  down: { code: 'ArrowDown', vk: 40 },
  left: { code: 'ArrowLeft', vk: 37 },
  right: { code: 'ArrowRight', vk: 39 },
  home: { code: 'Home', vk: 36 },
  end: { code: 'End', vk: 35 },
  pageup: { code: 'PageUp', vk: 33 },
  pagedown: { code: 'PageDown', vk: 34 },
  space: { code: 'Space', vk: 32, text: ' ' },
}

const PUNCTUATION: Record<string, string> = {
  '`': 'Backquote',
  '-': 'Minus',
  '=': 'Equal',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '\\': 'Backslash',
  ';': 'Semicolon',
  "'": 'Quote',
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
}

/**
 * A key name or a combination such as `Control+A`, `Shift+Enter` or `Meta+ArrowLeft`, as Chromium's
 * input event takes it. A key that is not one of these is refused, so a typo cannot type text.
 */
export function parseKeyWith(input: string, fail: (message: string) => Error): KeyStroke {
  const parts = input.split('+')
  const last = parts.pop() ?? ''
  let modifiers = 0
  for (const raw of parts) {
    const modifier = MODIFIERS[raw.trim().toLowerCase()]
    if (modifier === undefined) throw fail(`Unknown modifier "${raw}".`)
    modifiers |= modifier
  }
  const key = last.trim()
  if (key === '') throw fail('The key is empty.')
  const named = NAMED[key.toLowerCase()]
  if (named) {
    return {
      key: named.code === 'Space' ? ' ' : named.code,
      code: named.code,
      windowsVirtualKeyCode: named.vk,
      ...(named.text !== undefined && (modifiers & 2) === 0 ? { text: named.text } : {}),
      modifiers,
    }
  }
  if (/^f([1-9]|1[0-2])$/i.test(key)) {
    const n = Number(key.slice(1))
    return { key: `F${n}`, code: `F${n}`, windowsVirtualKeyCode: 111 + n, modifiers }
  }
  if ([...key].length === 1) {
    const char = key
    const upper = char.toUpperCase()
    const code = /[a-z]/i.test(char)
      ? `Key${upper}`
      : /[0-9]/.test(char)
        ? `Digit${char}`
        : PUNCTUATION[char]
    if (!code) throw fail(`Unknown key "${input}".`)
    const shift = (modifiers & 8) !== 0
    const typed = shift && /[a-z]/i.test(char) ? upper : char
    const vk = /[a-z]/i.test(char)
      ? upper.charCodeAt(0)
      : /[0-9]/.test(char)
        ? char.charCodeAt(0)
        : 0
    return {
      key: typed,
      code,
      windowsVirtualKeyCode: vk,
      ...((modifiers & (2 | 4)) === 0 ? { text: typed } : {}),
      modifiers,
    }
  }
  throw fail(`Unknown key "${input}". Use a key name or a combination.`)
}
