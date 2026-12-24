// Real form and saves, synthetic cameras, isolated MySQL/local image storage only.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const base = 'http://localhost:18880';
const code = ['12345678','C','JUAN','','PEREZ','','01/01/1990','01/01/2030','1234567890101','12345678',''].join('|');
async function fakeCamera(settings) {
    window.cameraTest = { calls: [], stopped: {} };
    const devices = settings.devices.map(id => ({ kind: 'videoinput', deviceId: id, label: 'Label ' + id }));
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
        enumerateDevices: async () => devices,
        getUserMedia: async constraints => {
            const id = constraints.video?.deviceId?.exact || 'permission';
            window.cameraTest.calls.push(id);
            if (settings.deny && id !== 'permission') throw new DOMException('Denied', 'NotAllowedError');
            if (settings.denied?.includes(id)) throw new DOMException('Camera unavailable', 'NotReadableError');
            const countKey = 'vehicle-camera-starts:' + id;
            const starts = Number(sessionStorage.getItem(countKey) || 0) + 1;
            sessionStorage.setItem(countKey, String(starts));
            if (settings.failOnSecondOpen === id && starts === 2) throw new DOMException('Camera busy', 'NotReadableError');
            if (settings.delay && id !== 'permission') await new Promise(resolve=>setTimeout(resolve,settings.delay));
            const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480;
            const ctx = canvas.getContext('2d'); ctx.fillStyle = '#eee'; ctx.fillRect(0,0,640,480);
            ctx.fillStyle = '#123'; ctx.font = '30px Arial'; ctx.fillText('CAMARA SINTETICA ' + id,20,220);
            const stream = canvas.captureStream(5);
            const timer = setInterval(() => ctx.fillRect(0,0,5,5),100);
            const track = stream.getVideoTracks()[0]; const stop = track.stop.bind(track);
            track.stop = () => { clearInterval(timer); window.cameraTest.stopped[id] = (window.cameraTest.stopped[id] || 0) + 1; stop(); };
            return stream;
        }
    }});
}
(async () => {
    for (const channel of ['msedge', 'chrome']) {
        const browser = await chromium.launch({ channel, headless: true });
        try {
            const cases = [
                { name: 'one camera assigned three times', devices: ['shared'], cameras: ['shared','shared','shared'], groups: [0,0,0] },
                { name: 'one camera selected by label', devices: ['shared'], cameras: ['Label shared','Label shared','Label shared'], groups: [0,0,0] },
                { name: 'shared ID from another origin with several devices', devices: ['shared','other','virtual'], cameras: ['old-shared','old-shared','old-shared'], groups: [0,0,0] },
                { name: 'one available camera replaces unavailable IDs', devices: ['shared'], cameras: ['old1','old2','old3'], groups: [0,0,0] },
                { name: 'two cameras with one shared assignment', devices: ['shared','other'], cameras: ['shared','shared','other'], groups: [0,0,1] },
                { name: 'three distinct cameras and retry after a second visit opens', devices: ['a','b','c'], cameras: ['a','b','c'], groups: [0,1,2], failOnSecondOpen: 'b' },
                { name: 'automatic capture waits for camera startup', devices: ['shared'], cameras: ['shared','shared','shared'], groups: [0,0,0], delay: 2000 },
                { name: 'unavailable shared camera still allows the visit to be saved', devices: ['shared'], cameras: ['shared','shared','shared'], groups: [0,0,0], deny: true },
                { name: 'only the photo from one unavailable camera is optional', devices: ['a','b','c'], cameras: ['a','b','c'], groups: [0,1,2], denied: ['b'] }
            ];
            for (const [index, settings] of cases.entries()) {
                const context = await browser.newContext({ viewport: { width: 1366, height: 1000 } });
                await context.addInitScript(fakeCamera, settings);
                await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
                const page = await context.newPage(); const errors = []; page.on('pageerror', e => { if (page.url().includes('/visit/')) errors.push(e.message); });
                try {
                    const control = async data => {
                        const response = await context.request.post(base + '/_visits_test_control', { headers: { 'X-Visits-Test': 'isolated-visits-test' }, data });
                        assert.equal(response.status(),200); const state = await response.json();
                        assert.equal(state.database, 'garita_visits_test'); assert.equal(state.storage,'local'); return state;
                    };
                    const before = await control({ photos: [1,1,1], cameras: settings.cameras });
                    await page.goto(base + '/login'); await page.fill('[name=username]','admin'); await page.fill('[name=password]','visits-test-only');
                    await Promise.all([page.waitForURL(url => !url.pathname.includes('/login')), page.click('button[type=submit]')]);
                    await page.goto(base + '/visit/create');
                    const firstSubmissionId = await page.locator('#vehicle-visit-form').getAttribute('data-submission-id');
                    await page.fill('#placa', (channel === 'chrome' ? 'SC' : 'SE') + 'C' + index); await page.fill('#cono','1'); await page.selectOption('#selectResidente','1');
                    await page.fill('#data',code); await page.press('#data','Enter');
                    if (settings.delay) assert.equal(await page.evaluate(()=>!!window.photo1),false,'scan happens before camera is ready');
                    if (settings.deny || settings.denied?.length) {
                        await page.getByText(/No se pudo capturar/).waitFor();
                        const calls = await page.evaluate(() => window.cameraTest.calls.filter(id => id !== 'permission'));
                        assert.deepEqual(calls,settings.deny ? ['shared'] : ['a','b','c','b','b','b']);
                        await page.waitForFunction(expectPartialPhotos => {
                            const component = document.querySelector('[data-vehicle-visit-component]').__livewire;
                            const photos = component.data.photoVersions;
                            return !component.capturePending.length && !component.messageInTransit && !component.updateQueue.length
                                && (expectPartialPhotos ? photos.licencia && photos.visitante : !Object.keys(photos).length);
                        }, !settings.deny);
                        assert.equal(await page.locator('#guardar').isEnabled(),true);
                        await Promise.all([page.waitForURL('**/visit/detailvisit/*'),page.click('#guardar')]);
                        const after = await control({});
                        assert.equal(after.visits.length,before.visits.length+1);
                        assert.equal(after.visit_logs,before.visit_logs+1);
                        const visit = after.visits.find(row => Number(row.id) === Number(new URL(page.url()).pathname.split('/').pop()));
                        assert.ok(visit);
                        const expectedPhotoPaths = settings.deny ? [false,false,false] : [true,false,true];
                        for (const [photoIndex,column] of ['path_licencia','path_placa','path_visitante'].entries()) {
                            assert.equal(!!visit[column],expectedPhotoPaths[photoIndex]);
                            if (visit[column]) {
                                const image = await context.request.get(base + '/visit/imagen?filename=' + encodeURIComponent(visit[column]));
                                assert.equal(image.status(),200); assert.match(image.headers()['content-type'],/^image\/jpeg/);
                            }
                        }
                        console.log('PASS '+channel+': photos from unavailable cameras are optional when saving a visit');
                    } else {
                        await page.waitForFunction(() => [1,2,3].every(n => { const v = document.querySelector('#video'+n); return v.videoWidth > 0 && !v.paused; }));
                        const preview = await page.evaluate(() => {
                            const videos = [1,2,3].map(n => document.querySelector('#video'+n));
                            return { calls: window.cameraTest.calls.filter(id => id !== 'permission'), same: videos.map(a => videos.map(b => a.srcObject === b.srcObject)) };
                        });
                        assert.equal(preview.calls.length,new Set(settings.groups).size);
                        for (let i=0;i<3;i++) for (let j=0;j<3;j++) assert.equal(preview.same[i][j], settings.groups[i] === settings.groups[j]);
                        await page.waitForFunction(()=>[window.photo1,window.photo2,window.photo3].every(photo=>photo?.startsWith('data:image/jpeg;base64,')));
                        await page.waitForFunction(()=>{const c=document.querySelector('[data-vehicle-visit-component]').__livewire;return Object.keys(c.data.photoVersions).length===3&&!c.messageInTransit&&!c.updateQueue.length;});
                        const beforeRender=await page.evaluate(()=>({streams:[1,2,3].map(n=>document.querySelector('#video'+n).srcObject),photos:[photo1,photo2,photo3]}).photos);
                        await page.evaluate(()=>document.querySelector('[data-vehicle-visit-component]').__livewire.call('$refresh'));
                        assert.deepEqual(await page.evaluate(()=>[photo1,photo2,photo3]),beforeRender);
                        assert.equal(await page.locator('img[id^=photo-preview-]').count(),3);
                        assert.equal(await page.evaluate(()=>[1,2,3].every(n=>document.querySelector('#canvas'+n).hidden)),true);
                        assert.deepEqual(await page.evaluate(()=>window.cameraTest.calls.filter(id=>id!=='permission')),preview.calls);
                        assert.equal(await page.evaluate(() => [photo1,photo2,photo3].every(photo => photo.startsWith('data:image/jpeg;base64,'))),true);
                        await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
                        const stopped = await page.evaluate(() => window.cameraTest.stopped);
                        for (const id of preview.calls) assert.equal(stopped[id],1,'stop each shared stream once');
                        await Promise.all([page.waitForURL('**/visit/detailvisit/*'),page.click('#guardar')]);
                        const after = await control({}); assert.equal(after.visits.length,before.visits.length+1); assert.equal(after.visit_logs,before.visit_logs+1);
                        const visit = after.visits.find(v => Number(v.id) === Number(page.url().split('/').pop())); assert.ok(visit);
                        for (const path of [visit.path_licencia,visit.path_placa,visit.path_visitante]) {
                            assert.ok(path); const image = await context.request.get(base + '/visit/imagen?filename=' + encodeURIComponent(path));
                            assert.equal(image.status(),200); assert.match(image.headers()['content-type'],/^image\/jpeg/);
                        }
                        if (settings.failOnSecondOpen) {
                            await Promise.all([page.waitForURL('**/visit/create'), page.getByRole('link',{name:'Aceptar'}).click()]);
                            const secondSubmissionId = await page.locator('#vehicle-visit-form').getAttribute('data-submission-id');
                            assert.notEqual(secondSubmissionId, firstSubmissionId, 'the following visit has a fresh submission ID');
                            await page.waitForFunction(() => [1,2,3].every(n => {
                                const video = document.querySelector('#video' + n);
                                return video.videoWidth > 0 && !video.paused;
                            }));
                            assert.deepEqual(await page.evaluate(() => window.cameraTest.calls.filter(id => id !== 'permission')), ['a','b','c','b']);
                            assert.deepEqual(await page.evaluate(() => ['a','b','c'].map(id => Number(sessionStorage.getItem('vehicle-camera-starts:' + id)))), [2,3,2]);
                            await page.fill('#placa',(channel === 'chrome' ? 'SC' : 'SE') + 'R' + index);
                            await page.fill('#cono','2'); await page.selectOption('#selectResidente','1');
                            await page.fill('#data',code); await page.press('#data','Enter');
                            await page.waitForFunction(() => [window.photo1,window.photo2,window.photo3]
                                .every(photo => photo?.startsWith('data:image/jpeg;base64,')));
                            await page.waitForFunction(() => {
                                const component = document.querySelector('[data-vehicle-visit-component]').__livewire;
                                return Object.keys(component.data.photoVersions).length === 3
                                    && !component.messageInTransit && !component.updateQueue.length;
                            });
                            await Promise.all([page.waitForURL('**/visit/detailvisit/*'),page.click('#guardar')]);
                            const secondId = Number(new URL(page.url()).pathname.split('/').pop());
                            const twiceSaved = await control({});
                            assert.equal(twiceSaved.visits.length,before.visits.length+2,'both consecutive registrations are saved');
                            const secondVisit = twiceSaved.visits.find(row => Number(row.id) === secondId);
                            assert.ok(secondVisit);
                            for (const path of [secondVisit.path_licencia,secondVisit.path_placa,secondVisit.path_visitante]) {
                                assert.ok(path);
                                assert.ok(![visit.path_licencia,visit.path_placa,visit.path_visitante].includes(path), 'each visit retains its own photos');
                                const image = await context.request.get(base + '/visit/imagen?filename=' + encodeURIComponent(path));
                                assert.equal(image.status(),200); assert.match(image.headers()['content-type'],/^image\/jpeg/);
                            }
                            console.log('PASS '+channel+': second consecutive visit recovers one camera after a temporary startup failure');
                        }
                    }
                    assert.deepEqual(errors,[]);
                    console.log('PASS '+channel+': '+settings.name);
                } finally { await context.close(); }
            }
        } finally { await browser.close(); }
    }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
