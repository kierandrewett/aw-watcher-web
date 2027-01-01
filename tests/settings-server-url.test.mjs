// Exercise the real settings submit handler and storage accessors, without a
// browser profile or network. Server text is the value submitted by the form.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

function loadSource(path, mocks, globals = {}) {
    const source = readFileSync(
        new URL(`../src/${path}`, import.meta.url),
        'utf8',
    )
    const exports = {}
    vm.runInNewContext(
        ts.transpileModule(source, {
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                target: ts.ScriptTarget.ES2020,
                esModuleInterop: true,
            },
        }).outputText,
        {
            exports,
            require(name) {
                assert.ok(name in mocks, `Unexpected dependency: ${name}`)
                return mocks[name]
            },
            console,
            ...globals,
        },
    )
    return exports
}

// Manifests of the two build families: Chromium declares <all_urls> as a host
// permission; Firefox grants only the loopback API and keeps <all_urls> optional.
const CHROMIUM_MANIFEST = {
    permissions: ['tabs', 'storage'],
    host_permissions: ['<all_urls>'],
}
const FIREFOX_MANIFEST = {
    permissions: ['tabs', 'storage', 'http://127.0.0.1:5600/api/*'],
}

async function saveServer(
    stored,
    input,
    isDevelopment,
    {
        storedHostname = 'synthetic-host',
        hostname = storedHostname,
        manifest = CHROMIUM_MANIFEST,
        grant = true,
    } = {},
) {
    const heartbeatData = { url: 'https://example.test/', title: 'Saved page' }
    const sharedBucket = {
        seen: ['2026-01-01T00:00:00.000Z'],
        notified: true,
    }
    // The names are those in the form, so that only the server can change.
    // A number is a setting stored by an older version as `serverPort`.
    const state = {
        ...(typeof stored === 'number'
            ? { serverPort: stored }
            : stored === undefined
              ? {}
              : { serverUrl: stored }),
        browserName: 'firefox',
        hostname: storedHostname,
        heartbeatData,
        sharedBucket,
    }
    let reloads = 0
    const permissionRequests = []
    const browser = {
        runtime: { reload: () => reloads++, getManifest: () => manifest },
        permissions: {
            async request(permissions) {
                permissionRequests.push(permissions)
                return grant
            },
            // The referrer option is off in the form, so saving drops its
            // optional permission; that path must not count as a request.
            async remove() {
                return true
            },
        },
        storage: {
            local: {
                async get(keys) {
                    const stored = [].concat(keys).filter((k) => k in state)
                    return Object.fromEntries(stored.map((k) => [k, state[k]]))
                },
                async set(values) {
                    Object.assign(state, values)
                },
                async remove(keys) {
                    for (const key of [].concat(keys)) delete state[key]
                },
            },
        },
    }
    const listeners = {}
    const button = {
        classList: { add() {}, remove() {} },
        textContent: '',
    }
    const field = (value) => ({
        value,
        addEventListener() {},
        setCustomValidity() {},
        reportValidity() {},
    })
    const nodes = {
        '#browser': field('firefox'),
        '#hostname': field('synthetic-host'),
        '#serverUrl': field(''),
        'button[type="submit"]': button,
        form: {
            querySelector: () => button,
            addEventListener: (name, listener) => (listeners[name] = listener),
        },
    }
    const document = {
        querySelector: (selector) => nodes[selector],
        addEventListener: (name, listener) => (listeners[name] = listener),
    }
    loadSource(
        'settings/main.ts',
        {
            'webextension-polyfill': browser,
            '../storage': loadSource('storage.ts', {
                'webextension-polyfill': browser,
            }),
            '../background/serverUrl': loadSource(
                'background/serverUrl.ts',
                {},
                { URL },
            ),
            '../background/helpers': {
                detectBrowser: () => 'firefox',
                getBrowser: async () => 'firefox',
                getReferrerPermissions: () => ({ permissions: [] }),
            },
            '../config': { isDevelopment },
            '../capture-exclusions': loadSource(
                'capture-exclusions.ts',
                {},
                { URL },
            ),
        },
        { document },
    )
    listeners.DOMContentLoaded()
    // The DOM listeners deliberately return void; drain their async work just
    // as the browser does before a user edits and submits the restored form.
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(button.disabled, false)
    const restored = nodes['#serverUrl'].value
    nodes['#serverUrl'].value = input
    nodes['#hostname'].value = hostname
    listeners.submit({ preventDefault() {}, target: nodes.form })
    await new Promise((resolve) => setImmediate(resolve))
    return {
        state,
        heartbeatData,
        sharedBucket,
        reloads,
        permissionRequests,
        restored,
    }
}

for (const isDevelopment of [false, true]) {
    const defaultPort = isDevelopment ? 5666 : 5600
    const mode = isDevelopment ? 'development' : 'production'
    for (const [stored, input] of [
        [undefined, String(defaultPort)],
        [undefined, `http://127.0.0.1:${defaultPort}/`],
        [`http://127.0.0.1:${defaultPort}`, ''],
        [undefined, ''],
        [5700, '5700'],
        ['https://aw.example.com', 'https://aw.example.com/'],
    ]) {
        test(`${mode}: saving ${stored} as '${input}' preserves the same server's heartbeat`, async () => {
            const { state, heartbeatData, sharedBucket, reloads } =
                await saveServer(stored, input, isDevelopment)
            assert.equal(
                reloads,
                1,
                'settings save must reach extension reload',
            )
            assert.equal(state.heartbeatData, heartbeatData)
            assert.deepEqual(state.sharedBucket, sharedBucket)
        })
    }
    for (const [stored, input] of [
        [undefined, '5700'],
        [5700, ''],
        [5700, '5800'],
        [undefined, 'https://aw.example.com'],
        ['https://aw.example.com', ''],
    ]) {
        test(`${mode}: saving ${stored} as '${input}' drops the old server's heartbeat`, async () => {
            const { state, reloads } = await saveServer(
                stored,
                input,
                isDevelopment,
            )
            assert.equal(
                reloads,
                1,
                'settings save must reach extension reload',
            )
            assert.equal(state.heartbeatData, undefined)
            // The popup's warning was about the old server's bucket. That it
            // was announced once stays, so it isn't announced again.
            assert.equal(state.sharedBucket.seen.length, 0)
            assert.equal(state.sharedBucket.notified, true)
        })
    }
}

test('a server is stored as its origin and replaces an older port setting', async () => {
    const { state } = await saveServer(5700, 'https://aw.example.com/', false)
    assert.equal(state.serverUrl, 'https://aw.example.com')
    assert.equal('serverPort' in state, false)
})

test('a blank server clears both the URL and an older port setting', async () => {
    for (const stored of [5700, 'https://aw.example.com']) {
        const { state } = await saveServer(stored, '', false)
        assert.equal('serverUrl' in state, false)
        assert.equal('serverPort' in state, false)
    }
})

test('the form shows an older port setting as the URL it means', async () => {
    const { restored } = await saveServer(5700, '5700', false)
    assert.equal(restored, 'http://127.0.0.1:5700')
})

test('an invalid server is refused and nothing is saved', async () => {
    const { state, reloads } = await saveServer(
        'https://aw.example.com',
        'https://aw.example.com/api',
        false,
    )
    assert.equal(reloads, 0)
    assert.equal(state.serverUrl, 'https://aw.example.com')
})

test('Chromium builds save a remote server without a permission prompt', async () => {
    const { state, permissionRequests } = await saveServer(
        undefined,
        'https://aw.example.com',
        false,
    )
    assert.deepEqual(permissionRequests, [])
    assert.equal(state.serverUrl, 'https://aw.example.com')
})

test('Firefox asks for the remote origin and saves once it is granted', async () => {
    const { state, permissionRequests, reloads } = await saveServer(
        undefined,
        'https://aw.example.com',
        false,
        { manifest: FIREFOX_MANIFEST },
    )
    // The request object comes from the settings page's realm: compare values.
    assert.equal(
        JSON.stringify(permissionRequests),
        JSON.stringify([{ origins: ['https://aw.example.com/*'] }]),
    )
    assert.equal(reloads, 1)
    assert.equal(state.serverUrl, 'https://aw.example.com')
})

test('Firefox keeps the old server when the origin is refused', async () => {
    const { state, reloads } = await saveServer(
        undefined,
        'https://aw.example.com',
        false,
        { manifest: FIREFOX_MANIFEST, grant: false },
    )
    assert.equal(reloads, 0)
    assert.equal('serverUrl' in state, false)
})

test('a loopback server never asks for a permission', async () => {
    const { permissionRequests } = await saveServer(
        undefined,
        'http://localhost:5700',
        false,
        { manifest: FIREFOX_MANIFEST },
    )
    assert.deepEqual(permissionRequests, [])
})

// The hostname is asked from the server, so a server on another port has to be
// reachable through these settings before there is one.
test('the server can be saved while the hostname is still unknown', async () => {
    const html = readFileSync(
        new URL('../src/settings/index.html', import.meta.url),
        'utf8',
    )
    const [input] = html.match(/<input[^>]*id="hostname"[^>]*>/)
    assert.doesNotMatch(input, /required/)

    const { state } = await saveServer(undefined, '5700', false, {
        storedHostname: '',
    })
    assert.equal('hostname' in state, false, 'an empty name must not be stored')
})

test('clearing the hostname makes the next start ask for it again', async () => {
    const { state } = await saveServer(5700, '5700', false, { hostname: '' })
    assert.equal('hostname' in state, false)
})
