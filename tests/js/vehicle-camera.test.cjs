const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const adapter = fs.readFileSync(path.join(__dirname, '../../public/js/vehicle-visit-camera.js'), 'utf8');

async function initialize({ available, configured, denied = [], failAttempts = {}, blockPermission = false }) {
    const roles = ['licencia', 'placa', 'visitante'];
    const dataset = {};
    roles.forEach((role, index) => {
        const suffix = role[0].toUpperCase() + role.slice(1);
        dataset['camera' + suffix] = configured[index];
        dataset['photo' + suffix] = 'true';
    });
    const listeners = new Map(), opened = [], stopped = [], remainingFailures = { ...failAttempts };
    const deniedDevices = new Set(denied);
    let permissionBlocked = blockPermission;
    const videos = roles.map(() => ({ srcObject: null, readyState: 0, videoWidth: 0, videoHeight: 0,
        async play() { this.readyState = 2; this.videoWidth = 640; this.videoHeight = 480; } }));
    const status = { hidden: true, style: {}, textContent: '' }, retry = { hidden: true, style: {}, addEventListener: (name, callback) => { retry.onClick = callback; } };
    const window = { addEventListener: (name, callback) => listeners.set(name, callback),
        dispatchEvent: event => listeners.get(event.type)?.(event) };
    const navigator = { mediaDevices: {
        enumerateDevices: async () => available.map(id => ({ kind: 'videoinput', deviceId: id, label: 'Camera ' + id })),
        getUserMedia: async constraints => {
            const id = constraints.video?.deviceId?.exact || 'permission';
            opened.push(id);
            if (id === 'permission' && permissionBlocked) throw Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
            if (deniedDevices.has(id)) throw Object.assign(new Error('Camera unavailable'), { name: 'NotReadableError' });
            if (remainingFailures[id]) {
                remainingFailures[id]--;
                throw Object.assign(new Error('Camera busy'), { name: 'NotReadableError' });
            }
            const track = { readyState: 'live', stop: () => { track.readyState = 'ended'; stopped.push(id); } };
            return { getTracks: () => [track] };
        },
    } };
    const document = { getElementById: id => id === 'vehicle-camera-status' ? status : id === 'vehicle-camera-retry' ? retry
        : id.startsWith('video') ? videos[Number(id.slice(-1)) - 1] : {} };
    vm.runInNewContext(adapter, { window, navigator, document, HTMLMediaElement: { HAVE_CURRENT_DATA: 2 }, setTimeout,
        Promise, Date, Map, Object, String });
    window.VehicleVisitCamera.initialize({ querySelector: () => ({ dataset }) }, {}, {});

    async function waitFor(predicate) {
        const deadline = Date.now() + 2500;
        while (!predicate()) {
            if (Date.now() >= deadline) throw new Error('Camera initialization timed out');
            await new Promise(resolve => setTimeout(resolve, 10));
        }
    }

    await waitFor(() => retry.hidden === videos.every(video => video.srcObject));
    return {
        videos, opened, stopped, status, retry,
        leave: () => listeners.get('pagehide')(),
        resume: () => { listeners.get('vehicle:resume-cameras')(); },
        allowPermission: () => { permissionBlocked = false; },
        retryCameras: () => window.dispatchEvent({ type: 'vehicle:retry-cameras' }),
    };
}

test('a shared saved ID from another origin still uses one stream with several devices available', async () => {
    const state = await initialize({ available: ['droidcam', 'webcam', 'virtual'], configured: ['old-id', 'old-id', 'old-id'] });
    assert.deepEqual(state.opened.filter(id => id !== 'permission'), ['droidcam']);
    assert.ok(state.videos.every(video => video.srcObject === state.videos[0].srcObject));
    assert.ok(state.videos[0].srcObject);
    state.leave();
    assert.deepEqual(state.stopped, ['permission', 'droidcam']);
});

test('a temporarily unavailable camera retries without reopening healthy cameras', async () => {
    const state = await initialize({ available: ['a', 'b', 'c'], configured: ['a', 'b', 'c'], failAttempts: { b: 1 } });
    assert.deepEqual(state.opened.filter(id => id !== 'permission'), ['a', 'b', 'c', 'b']);
    assert.ok(state.videos.every(video => video.srcObject));
    assert.equal(state.retry.hidden, true);
});

test('several roles assigned to a temporarily unavailable camera share its retry stream', async () => {
    const state = await initialize({ available: ['a', 'b'], configured: ['a', 'b', 'b'], failAttempts: { b: 2 } });
    assert.deepEqual(state.opened.filter(id => id !== 'permission'), ['a', 'b', 'b', 'b']);
    assert.equal(state.videos[1].srcObject, state.videos[2].srcObject);
    assert.ok(state.videos[0].srcObject);
});

test('a shared saved ID and labels open the same camera once', async () => {
    for (const id of ['a', 'Camera a']) {
        const state = await initialize({ available: ['a', 'b'], configured: [id, id, id] });
        assert.deepEqual(state.opened.filter(opened => opened !== 'permission'), ['a']);
        assert.ok(state.videos.every(video => video.srcObject === state.videos[0].srcObject));
    }
});

test('distinct stale assignments stay distinct and a repeated stale assignment stays shared', async () => {
    const state = await initialize({ available: ['a', 'b', 'c'], configured: ['old-a', 'old-b', 'old-b'] });
    assert.deepEqual(state.opened.filter(id => id !== 'permission'), ['a', 'b']);
    assert.notEqual(state.videos[0].srcObject, state.videos[1].srcObject);
    assert.equal(state.videos[1].srcObject, state.videos[2].srcObject);
});

test('one available camera remains shared across all three roles', async () => {
    const state = await initialize({ available: ['a'], configured: ['old-a', 'old-b', 'old-c'] });
    assert.deepEqual(state.opened.filter(id => id !== 'permission'), ['a']);
    assert.ok(state.videos.every(video => video.srcObject === state.videos[0].srcObject));
});

test('a failed shared fallback is attempted a limited number of times before showing retry', async () => {
    const state = await initialize({ available: ['a', 'b'], configured: ['old-id', 'old-id', 'old-id'], denied: ['a'] });
    assert.deepEqual(state.opened.filter(id => id !== 'permission'), ['a', 'a', 'a', 'a']);
    assert.ok(state.videos.every(video => video.srcObject === null));
    assert.equal(state.retry.hidden, false);
    assert.match(state.status.textContent, /licencia, placa, visitante/);
});

test('permission denial waits for an operator retry before requesting access again', async () => {
    const state = await initialize({ available: ['a'], configured: ['a', 'a', 'a'], blockPermission: true });
    assert.deepEqual(state.opened, ['permission']);
    assert.equal(state.retry.hidden, false);
    assert.match(state.status.textContent, /Permita el acceso/);
    state.allowPermission();
    state.retryCameras();
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(state.opened.filter(id => id === 'permission').length, 2);
    assert.ok(state.videos.every(video => video.srcObject));
});
