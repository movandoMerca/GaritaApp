// Standalone OCR/UI regression suite. No Laravel server, database or real identity documents.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = path.resolve(__dirname, '../..');
const fieldNames = ['Primer_Nombre', 'Segundo_Nombre', 'Primer_Apellido', 'Segundo_Apellido', 'cui'];

function harness() {
    const view = fs.readFileSync(path.join(root, 'resources/views/visits/pedestrian.blade.php'), 'utf8');
    let form = view.match(/<form[\s\S]*<\/form>/)[0];
    form = form.replace(/@foreach \(\['Primer_Nombre'[\s\S]*?@endforeach/, () => {
        const template = view.slice(view.indexOf('<div class="form-group col-md-6">'), view.indexOf('@endforeach'));
        return fieldNames.slice(0, 4).map((field, i) => template
            .replace(/{{ \$field }}/g, field)
            .replace(/{{ \$definition\[0\] }}/g, field)
            .replace(/{{ \$definition\[1\] }}/g, [30, 70, 45, 70][i])
            .replace(/@if\(in_array[\s\S]*?@endif/, i === 0 || i === 2 ? 'required' : '')).join('');
    });
    form = form.replace(/@foreach \(\$residents[\s\S]*?@endforeach/, '<option value="1" data-address="Casa de prueba">Residente de prueba</option>');
    form = form.replace(/{{ route\('save.pedestrian.visits'\) }}/g, '/save')
        .replace(/{{ route\('home'\) }}/g, '/').replace(/{{ auth\(\)->id\(\) }}/g, 'test')
        .replace(/{{ asset\('([^']+)'\) }}/g, '/$1')
        .replace(/{{ date\('Y-m-d'\) }}/g, new Date().toISOString().slice(0, 10))
        .replace('@csrf', '<input name="_token" value="test" type="hidden">');
    assert.ok(!/@foreach|{{|@if/.test(form), 'test fixture renders the real form without unresolved Blade');
    return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
        view.match(/<style>[\s\S]*?<\/style>/)[0] +
        '<link rel="stylesheet" href="/vendor/cropperjs/cropper.min.css"></head><body>' + form +
        '<script>window.$=s=>({select2(){return this},on(e,f){document.querySelector(s).addEventListener(e,f);return this}});</script>' +
        '<script src="/vendor/tesseract/tesseract.min.js"></script><script src="/vendor/cropperjs/cropper.min.js"></script>' +
        '<script src="/js/dpi-parser.js"></script><script src="/js/dpi-ocr.js"></script><script src="/js/pedestrian-visit.js"></script></body></html>';
}

function syntheticDpi(options = {}) {
    const card = document.createElement('canvas');
    card.width = 1600; card.height = 1009;
    const ctx = card.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1600, 1009);
    ctx.translate(800, 504); ctx.rotate((options.angle || 0) * Math.PI / 180);
    ctx.translate(-800 + (options.dx || 0), -504 + (options.dy || 0));
    const gradient = ctx.createLinearGradient(0, 0, 1600, 1009);
    gradient.addColorStop(0, '#afcfdf'); gradient.addColorStop(0.5, '#e5efea'); gradient.addColorStop(1, '#b9d4e0');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, 1600, 1009);
    ctx.strokeStyle = '#a7bdcc'; ctx.lineWidth = 1;
    for (let y = 10; y < 1000; y += 14) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.bezierCurveTo(400, y - 30, 900, y + 30, 1600, y); ctx.stroke();
    }
    ctx.fillStyle = '#777'; ctx.fillRect(1200, 360, 300, 490);
    ctx.fillStyle = '#a9a9a9'; ctx.beginPath(); ctx.ellipse(1350, 510, 100, 130, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#bca873'; ctx.fillRect(180, 400, 220, 200);
    ctx.fillStyle = '#17252f';
    function text(value, x, y, size = 42) { ctx.font = '600 ' + size + 'px Arial'; ctx.fillText(value, x, y); }
    text('DOCUMENTO SINTETICO DE PRUEBA', 80, 100, 40);
    text('CODIGO UNICO DE IDENTIFICACION', 60, 230, 20);
    text('CUI', 170, 260, 23);
    text('1234 56789 0101', 65, options.mergeCuiName ? 300 : 325, 42);
    const x = options.old ? 500 : 565;
    const nameRows = options.names || ['MARIA', 'LUCIA'];
    const shift = nameRows.length > 2 ? 40 : 0;
    const nameLabel = options.old ? 'NOMBRE:' : 'NOMBRE / GIVEN NAMES';
    ctx.font = '600 23px Arial';
    const nameLabelWidth = ctx.measureText(nameLabel).width;
    text(nameLabel, x, 245, 23);
    if (options.labelNoise) text('LAA', x + nameLabelWidth + 5, 245, 14);
    nameRows.forEach((name, index) => text(name, x, 300 + index * 50));
    if (options.mergeCuiName) text(nameRows[0].split(/\s+/).slice(-1)[0], x, 300);
    if (options.watermark) {
        ctx.fillStyle = '#71818a';
        text('FONDO', x + 150, 337, 15);
        ctx.fillStyle = '#17252f';
    }
    text(options.old ? 'APELLIDO:' : 'APELLIDOS / SURNAME', x, 390 + shift, 23);
    text('PEREZ', x, 440 + shift); text('LOPEZ', x, 490 + shift);
    text('NACIONALIDAD', x, 565 + shift, 23); text('GTM', x, 610 + shift);
    text('SEXO', x, 660 + shift, 23); text('FEMENINO', x, 700 + shift, 28);
    text('FECHA DE NACIMIENTO', x, 755 + shift, 23); text('17JUL1997', x, 815 + shift);
    text('FIRMA', x, 920 + shift, 23); text('15JUN2023', 1260, 970, 23);
    const output = document.createElement('canvas');
    output.width = options.width || 1600; output.height = Math.round(output.width / 1.586);
    const target = output.getContext('2d');
    target.filter = options.blur ? 'blur(' + options.blur + 'px)' : 'none';
    target.drawImage(card, 0, 0, output.width, output.height);
    return output;
}

async function fakeCamera() {
    const canvas = document.createElement('canvas');
    canvas.width = 1280; canvas.height = 720;
    canvas.getContext('2d').fillRect(0, 0, 1280, 720);
    window.fakeStopped = 0;
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
        enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'droid-test', label: 'DroidCam de prueba' }],
        getUserMedia: async () => {
            const stream = canvas.captureStream(10);
            const timer = setInterval(() => canvas.getContext('2d').fillRect(0, 0, 1280, 720), 80);
            const track = stream.getVideoTracks()[0];
            const stop = track.stop.bind(track);
            track.stop = () => { window.fakeStopped++; clearInterval(timer); stop(); };
            return stream;
        }
    } });
}

async function done(page) {
    await page.waitForFunction(() => document.querySelector('#dpi-progress').hidden && !document.querySelector('#dpi-save').disabled, null, { timeout: 60000 });
}

(async () => {
    const server = http.createServer((request, response) => {
        const pathname = new URL(request.url, 'http://localhost').pathname;
        if (pathname === '/') { response.setHeader('Content-Type', 'text/html; charset=utf-8'); response.end(harness()); return; }
        const filename = path.resolve(root, 'public', '.' + pathname);
        if (!filename.startsWith(path.join(root, 'public') + path.sep)) { response.writeHead(403).end(); return; }
        fs.readFile(filename, (error, bytes) => {
            if (error) { response.writeHead(404).end(); return; }
            response.setHeader('Content-Type', filename.endsWith('.js') ? 'text/javascript' : filename.endsWith('.css') ? 'text/css' : 'application/octet-stream');
            response.end(bytes);
        });
    });
    let browser;
    try {
        await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
        const base = 'http://127.0.0.1:' + server.address().port;
        browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
        const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
        const errors = [], external = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', route => {
            const url = route.request().url();
            if (url.startsWith(base) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
            external.push(url); return route.abort();
        });
        await page.goto(base);
        await page.addScriptTag({ content: 'window.syntheticDpi=' + syntheticDpi.toString() });
        const corpus = [
            { name: 'bilingüe con fondo de seguridad', width: 1600 },
            { name: 'formato antiguo y desplazamiento', old: true, width: 1200, dx: -20, dy: 12, angle: 0.6 },
            { name: 'bilingüe con menor resolución y desenfoque', width: 960, dx: 25, angle: -0.8, blur: 0.4 },
            { name: 'formato antiguo de 800px', old: true, width: 800, blur: 0.3 },
            { name: 'un nombre en formato bilingüe', names: ['ANDRES'] },
            { name: 'un nombre junto a ruido de rótulo en formato antiguo', old: true, names: ['ANDRES'], labelNoise: true },
            { name: 'tres nombres en una fila', names: ['JUAN CARLOS ALEJANDRO'], watermark: true },
            { name: 'tres nombres en una fila en formato antiguo', old: true, names: ['JUAN CARLOS ALEJANDRO'] },
            { name: 'tres nombres en dos filas y CUI en la misma línea', names: ['JUAN', 'CARLOS ALEJANDRO'], mergeCuiName: true },
            { name: 'tres nombres en tres filas en formato antiguo', old: true, names: ['JUAN', 'CARLOS', 'ALEJANDRO'] },
            { name: 'tres nombres en tres filas en formato bilingüe', names: ['JUAN', 'CARLOS', 'ALEJANDRO'] }
        ];
        const standard = { Primer_Nombre: 'MARIA', Segundo_Nombre: 'LUCIA', Primer_Apellido: 'PEREZ', Segundo_Apellido: 'LOPEZ', cui: '1234567890101' };
        const expected = Object.assign({}, standard);
        await page.evaluate(async () => {
            window.realWorker = await Tesseract.createWorker('spa', 1, { workerPath: '/vendor/tesseract/worker.min.js', corePath: '/vendor/tesseract/core', langPath: '/vendor/tesseract/lang' },
                { load_system_dawg: '0', load_freq_dawg: '0' });
        });
        for (const sample of corpus) {
            const expected = Object.assign({}, standard);
            if (sample.names) {
                const names = sample.names.join(' ').trim().split(/\s+/);
                expected.Primer_Nombre = names[0];
                expected.Segundo_Nombre = names.slice(1).join(' ');
            }
            const result = await page.evaluate(async sample => {
                const start = performance.now();
                const samples = [];
                const result = await DpiOcr.read(syntheticDpi(sample), realWorker, { onSample: data => samples.push(data) });
                return { ...result, samples, elapsed: Math.round(performance.now() - start) };
            }, sample);
            console.log(sample.name + ': ' + JSON.stringify({ values: result.values, complete: result.complete, passes: result.passes, elapsed: result.elapsed }));
            assert.deepEqual(result.values, expected, sample.name + ': ' + JSON.stringify(result.samples));
            assert.equal(result.complete, true, sample.name + ': ' + JSON.stringify(result.samples));
            assert.ok(result.passes <= 8);
            assert.equal(result.timedOut, false);
            assert.equal(result.error, null);
        }
        await page.evaluate(async () => { await realWorker.terminate(); });

        const boundaries = await page.evaluate(async () => {
            const image = syntheticDpi({ width: 600 });
            const scale = DpiOcr.scale(image, 1800, true);
            let stopped = 0, calls = 0;
            const stalled = { setParameters: async () => {}, recognize: () => new Promise(() => {}) };
            const timed = await DpiOcr.read(image, stalled, { timeoutMs: 30, onStop: () => stopped++ });
            const empty = { setParameters: async () => {}, recognize: async () => { calls++; return { data: { text: '', blocks: [], confidence: 0 } }; } };
            const limited = await DpiOcr.read(image, empty, { maxPasses: 3 });
            const limitedCalls = calls;
            const exhausted = await DpiOcr.read(image, empty);
            let late, partialCalls = 0, partialStops = 0;
            const partialWorker = { setParameters: async () => {}, recognize: async () => {
                if (!partialCalls++) return { data: { text: '1234 56789 0101', blocks: [], confidence: 90 } };
                return new Promise(resolve => { late = resolve; });
            } };
            const partial = await DpiOcr.read(image, partialWorker, { timeoutMs: 100, onStop: () => partialStops++ });
            const beforeLate = JSON.stringify(partial);
            if (late) late({ data: { text: '9999 99999 9999', blocks: [], confidence: 99 } });
            await new Promise(resolve => setTimeout(resolve, 10));
            return { width: scale.width, warning: DpiOcr.quality(image).warning, timed, stopped, calls: limitedCalls,
                limited, exhausted, partial, partialStops, lateIgnored: beforeLate === JSON.stringify(partial) };
        });
        assert.equal(boundaries.width, 1800);
        assert.match(boundaries.warning, /resolución/);
        assert.equal(boundaries.timed.timedOut, true);
        assert.equal(boundaries.stopped, 1);
        assert.equal(boundaries.calls, 3);
        assert.equal(boundaries.limited.complete, false);
        assert.equal(boundaries.exhausted.passes, 8);
        assert.equal(boundaries.partial.values.cui, '');
        assert.equal(boundaries.partial.timedOut, true);
        assert.equal(boundaries.partialStops, 1);
        assert.equal(boundaries.lateIgnored, true);
        console.log('PASS: real OCR corpus, real upscaling, quality warning, deadline and pass budget');


        // Native photo, real OCR, immutable fields and strict save gating.
        await page.goto(base);
        await page.addScriptTag({ content: 'window.syntheticDpi=' + syntheticDpi.toString() });
        assert.equal(await page.locator('#Fecha_nac').count(),0);
        await page.evaluate(()=>{ const read=DpiOcr.read; DpiOcr.read=async(...args)=>{const result=await read(...args); window.uiOcrResult=result; return result;}; });
        const photo = await page.evaluate(() => syntheticDpi({ width:3200 }).toDataURL('image/jpeg',0.95).split(',')[1]);
        await page.locator('#dpi-native-file').setInputFiles({ name:'android-photo.jpg',mimeType:'image/jpeg',buffer:Buffer.from(photo,'base64') });
        await page.waitForFunction(() => !document.querySelector('#dpi-use-crop').disabled);
        assert.ok(await page.evaluate(()=>document.querySelector('#dpi-crop-image').naturalWidth)>2400,'original photo retains detail before cropping');
        await page.click('#dpi-use-crop');
        await page.waitForFunction(()=>!document.querySelector('#dpi-review').hidden && document.querySelector('#dpi-crop-panel').hidden && document.querySelector('#dpi-progress').hidden);
        for(const field of fieldNames) {
            assert.equal(await page.inputValue('#'+field),expected[field]);
            assert.equal(await page.locator('#'+field).getAttribute('readonly'),'');
        }
        assert.equal(await page.isDisabled('#dpi-save'),true,'resident is required');
        await page.selectOption('#pedestrian-resident','1');
        assert.equal(await page.isEnabled('#dpi-save'),true);
        await page.route('**/saved',route=>route.fulfill({contentType:'text/html',body:'Saved'}));
        await page.route('**/save',route=>{
            const body=route.request().postDataBuffer().toString('latin1');
            assert.ok(!body.includes('name="Fecha_nac"'));
            assert.match(body,/name="cui"\r\n\r\n1234567890101/);
            return route.fulfill({status:201,contentType:'application/json',body:JSON.stringify({redirect_url:base+'/saved'})});
        });
        await Promise.all([page.waitForURL('**/saved'),page.click('#dpi-save')]);

        for(const orientation of [3,6,8]) {
            await page.goto(base);
            await page.addScriptTag({content:'window.syntheticDpi='+syntheticDpi.toString()});
            const bytes=await page.evaluate(orientation=>{
                const source=syntheticDpi(),canvas=document.createElement('canvas');
                canvas.width=orientation===3?source.width:source.height;
                canvas.height=orientation===3?source.height:source.width;
                const ctx=canvas.getContext('2d');
                if(orientation===3){ctx.translate(canvas.width,canvas.height);ctx.rotate(Math.PI);}
                if(orientation===6){ctx.translate(0,canvas.height);ctx.rotate(-Math.PI/2);}
                if(orientation===8){ctx.translate(canvas.width,0);ctx.rotate(Math.PI/2);}
                ctx.drawImage(source,0,0);
                return canvas.toDataURL('image/jpeg',0.95).split(',')[1];
            },orientation);
            const segment=Buffer.alloc(36);
            segment.writeUInt16BE(0xffe1,0);segment.writeUInt16BE(34,2);segment.write('Exif\0\0',4,'binary');
            segment.write('II',10);segment.writeUInt16LE(42,12);segment.writeUInt32LE(8,14);
            segment.writeUInt16LE(1,18);segment.writeUInt16LE(0x112,20);segment.writeUInt16LE(3,22);
            segment.writeUInt32LE(1,24);segment.writeUInt16LE(orientation,28);
            const jpeg=Buffer.from(bytes,'base64'),file=Buffer.concat([jpeg.subarray(0,2),segment,jpeg.subarray(2)]);
            await page.locator('#dpi-native-file').setInputFiles({name:'exif.jpg',mimeType:'image/jpeg',buffer:file});
            await page.waitForFunction(()=>!document.querySelector('#dpi-use-crop').disabled);
            await page.click('#dpi-use-crop');
            await page.waitForFunction(()=>!document.querySelector('#dpi-review').hidden && document.querySelector('#dpi-crop-panel').hidden && document.querySelector('#dpi-progress').hidden);
            for(const field of fieldNames)assert.equal(await page.inputValue('#'+field),expected[field],'EXIF '+orientation+' '+field);
        }
        console.log('PASS EXIF 90, 180 and 270 degree native JPEG orientations');
        await page.goto(base);
        await page.evaluate(()=>{
            Tesseract.createWorker=async()=>({terminate:async()=>{}});
            DpiOcr.read=async(canvas,worker,options)=>{
                const result=DpiParser.analyze([{names:'ANA',confidence:99,source:'one'}]);
                options.onAnalysis(result);
                return result;
            };
        });
        await page.locator('#dpi-native-file').setInputFiles({name:'uncertain.jpg',mimeType:'image/jpeg',buffer:Buffer.from(photo,'base64')});
        await page.waitForFunction(()=>!document.querySelector('#dpi-use-crop').disabled);
        await page.click('#dpi-use-crop');
        await page.waitForFunction(()=>!document.querySelector('#dpi-review').hidden && document.querySelector('#dpi-crop-panel').hidden && document.querySelector('#dpi-progress').hidden);
        await page.selectOption('#pedestrian-resident','1');
        assert.equal(await page.isDisabled('#dpi-save'),true);
        assert.equal(await page.inputValue('#Primer_Nombre'),'');
        assert.match(await page.locator('#dpi-status').innerText(),/otra foto/);
        assert.deepEqual(errors,[]);
        assert.deepEqual(external,[]);

        await page.goto(base);
        await page.clock.install();
        await page.evaluate(()=>{ Tesseract.createWorker=()=>new Promise(resolve=>{window.resolveLateWorker=resolve;});window.lateTerminations=0; });
        await page.locator('#dpi-native-file').setInputFiles({name:'timeout.jpg',mimeType:'image/jpeg',buffer:Buffer.from(photo,'base64')});
        await page.waitForFunction(()=>!document.querySelector('#dpi-use-crop').disabled);
        await page.click('#dpi-use-crop');
        await page.waitForFunction(()=>typeof window.resolveLateWorker==='function');
        await page.clock.fastForward(30001);
        await page.waitForFunction(()=>document.querySelector('#dpi-progress').hidden);
        assert.equal(await page.isDisabled('#dpi-save'),true);
        await page.evaluate(()=>resolveLateWorker({terminate(){window.lateTerminations++;}}));
        await page.waitForFunction(()=>window.lateTerminations===1);
        assert.equal(await page.inputValue('#cui'),'');
        console.log('PASS native full-resolution photo, real autofill without birth, save gating, uncertain recapture and late worker cleanup');

    } finally {
        if (browser) await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
