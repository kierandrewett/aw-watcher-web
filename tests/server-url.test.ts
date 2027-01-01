import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  isLoopbackOrigin,
  parseServerUrl,
  serverBaseUrl,
} from '../src/background/serverUrl.ts'

describe('parseServerUrl', () => {
  it('reads a bare port as that port on loopback', () => {
    assert.equal(parseServerUrl(5700), 'http://127.0.0.1:5700')
    assert.equal(parseServerUrl(' 5700 '), 'http://127.0.0.1:5700')
    assert.equal(parseServerUrl('1'), 'http://127.0.0.1:1')
    assert.equal(parseServerUrl('65535'), 'http://127.0.0.1:65535')
  })

  it('reduces an http(s) URL to its origin', () => {
    assert.equal(
      parseServerUrl('https://aw.example.com'),
      'https://aw.example.com',
    )
    assert.equal(
      parseServerUrl('https://aw.example.com/'),
      'https://aw.example.com',
    )
    assert.equal(
      parseServerUrl('http://aw.example.com:8080'),
      'http://aw.example.com:8080',
    )
    // The default port for the scheme is dropped, as browsers do.
    assert.equal(
      parseServerUrl('https://aw.example.com:443'),
      'https://aw.example.com',
    )
    assert.equal(
      parseServerUrl(' http://192.0.2.10:5600 '),
      'http://192.0.2.10:5600',
    )
  })

  it('rejects anything but a port or a bare http(s) origin', () => {
    for (const value of [
      undefined,
      null,
      NaN,
      '',
      '0',
      '65536',
      '-1',
      '56.5',
      '5600abc',
      'localhost:5700',
      'aw.example.com',
      'ftp://aw.example.com',
      'javascript:alert(1)',
      'https://user:pass@aw.example.com',
      'https://aw.example.com/api',
      'https://aw.example.com/?x=1',
      'https://aw.example.com/#top',
    ]) {
      assert.equal(parseServerUrl(value), undefined, String(value))
    }
  })
})

describe('serverBaseUrl', () => {
  it('keeps the existing defaults when nothing is stored', () => {
    assert.equal(serverBaseUrl(undefined, false), 'http://127.0.0.1:5600')
    assert.equal(serverBaseUrl(undefined, true), 'http://127.0.0.1:5666')
  })

  it('uses a stored port or URL in both modes', () => {
    assert.equal(serverBaseUrl(5700, false), 'http://127.0.0.1:5700')
    assert.equal(serverBaseUrl(5700, true), 'http://127.0.0.1:5700')
    assert.equal(
      serverBaseUrl('https://aw.example.com', true),
      'https://aw.example.com',
    )
  })

  it('falls back to the default for an invalid stored value', () => {
    assert.equal(
      serverBaseUrl('evil.example:80', false),
      'http://127.0.0.1:5600',
    )
    assert.equal(serverBaseUrl(70000, false), 'http://127.0.0.1:5600')
  })
})

describe('isLoopbackOrigin', () => {
  it('tells this machine from other servers', () => {
    assert.equal(isLoopbackOrigin('http://127.0.0.1:5600'), true)
    assert.equal(isLoopbackOrigin('http://localhost:5600'), true)
    assert.equal(isLoopbackOrigin('http://[::1]:5600'), true)
    assert.equal(isLoopbackOrigin('https://aw.example.com'), false)
    assert.equal(isLoopbackOrigin('http://192.0.2.10:5600'), false)
  })
})
