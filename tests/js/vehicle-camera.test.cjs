const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const adapter = fs.readFileSync(path.join(__dirname, '../../public/js/vehicle-visit-camera.js'), 'utf8');

async function initialize({ available, configured, denied = [], failAttempts = {}, blockPermission = false,
    holdDevices = [], waitForInitialization = true }) {
    const roles = ['licencia', 'placa', 'visitante'];
    const dataset = {};
    roles.forEach((role, index) => {
        const suffix = role[0].toUpperCase() + role.slice(1);
        dataset['camera' + suffix] = configured[index];
        dataset['photo' + suffix] = 'true';
    });
    const listeners = new Map(), opened = [], stopped = [], reported = [], heldOpens = new Map(),
        remainingFailures = { ...failAttempts };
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
            if (deniedDevices.has(id)) throw Object.assign(new Error('Camera permission denied'), { name: 'NotAllowedError' });
            if (remainingFailures[id]) {
                remainingFailures[id]--;
                throw Object.assign(new Error('Camera busy'), { name: 'NotReadableError' });
            }
            const createStream = () => {
                const track = { readyState: 'live', stop: () => { track.readyState = 'ended'; stopped.push(id); } };
                return { getTracks: () => [track] };
            };
            if (holdDevices.includes(id)) {
                return new Promise(resolve => heldOpens.set(id, () => resolve(createStream())));
            }
            return createStream();
        },
    } };
    const document = { getElementById: id => id === 'vehicle-camera-status' ? status : id === 'vehicle-camera-retry' ? retry
        : id.startsWith('video') ? videos[Number(id.slice(-1)) - 1] : {} };
    vm.runInNewContext(adapter, { window, navigator, document, HTMLMediaElement: { HAVE_CURRENT_DATA: 2 }, setTimeout,
        Promise, Date, Map, Object, String });
    const component = { call: (...arguments_) => { reported.push(arguments_); return Promise.resolve(); } };
    window.VehicleVisitCamera.initialize({ querySelector: () => ({ dataset }) }, component);

    async function waitFor(predicate) {
        const deadline = Date.now() + 2500;
        while (!predicate()) {
            if (Date.now() >= deadline) throw new Error('Camera initialization timed out');
            await new Promise(resolve => setTimeout(resolve, 10));
        }
    }

    if (waitForInitialization) await waitFor(() => retry.hidden === videos.every(video => video.srcObject));
    return {
        videos, opened, stopped, reported, status, retry,
        leave: () => listeners.get('pagehide')(),
        resume: () => { listeners.get('vehicle:resume-cameras')(); },
        enableDevice: id => deniedDevices.delete(id),
        waitForCameras: () => waitFor(() => videos.every(video => video.srcObject)),
        allowPermission: () => { permissionBlocked = false; },
        retryCameras: () => window.dispatchEvent({ type: 'vehicle:retry-cameras' }),
        reset: generation => window.dispatchEvent({ type: 'vehicle:reset-cameras', detail: { generation } }),
        waitForHeldDevice: id => waitFor(() => heldOpens.has(id)),
        releaseDevice: id => heldOpens.get(id)?.(),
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

test('a denied camera is skipped while the operator can retry the shared camera', async () => {
    const state = await initialize({ available: ['a', 'b'], configured: ['old-id', 'old-id', 'old-id'], denied: ['a'] });
    assert.deepEqual(state.opened.filter(id => id !== 'permission'), ['a']);
    assert.ok(state.videos.every(video => video.srcObject === null));
    assert.equal(state.retry.hidden, false);
    assert.match(state.status.textContent, /licencia, placa, visitante/);
    assert.equal(JSON.stringify(state.reported.at(-1)), JSON.stringify(['cameraAvailability', 0, ['licencia', 'placa', 'visitante']]));
    state.enableDevice('a');
    state.retryCameras();
    await state.waitForCameras();
    assert.equal(state.retry.hidden, true);
    assert.equal(JSON.stringify(state.reported.at(-1)), JSON.stringify(['cameraAvailability', 0, []]));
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

test('a new capture does not report cameras as unavailable while they are still opening', async () => {
    const state = await initialize({ available: ['a'], configured: ['a', 'a', 'a'], holdDevices: ['a'],
        waitForInitialization: false });
    await state.waitForHeldDevice('a');
    state.reset(1);
    assert.equal(state.reported.length, 0);
    state.releaseDevice('a');
    await state.waitForCameras();
    assert.equal(JSON.stringify(state.reported.at(-1)), JSON.stringify(['cameraAvailability', 1, []]));
});
