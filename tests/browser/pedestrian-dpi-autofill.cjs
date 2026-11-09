// Run against the isolated test server described in README.md, after the MySQL suite.
const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const base = process.env.VISITS_BASE_URL || 'http://127.0.0.1:18880';
if (!['localhost', '127.0.0.1', 'garita-visits-web-test'].includes(new URL(base).hostname)) throw new Error('Use a local isolated test server.');

async function fakeCamera() {
    window.dpiTest = { opened: 0, stopped: 0, requests: [], failEnumerate: false };
    const enumerate = async () => {
        if (window.dpiTest.failEnumerate) throw new Error('Device list unavailable');
        return [
            { kind: 'videoinput', label: 'Cámara frontal de prueba', deviceId: 'fake-front' },
            { kind: 'videoinput', label: 'Cámara trasera de prueba', deviceId: 'fake-rear' }
        ];
    };
    const mediaDevices = { enumerateDevices: enumerate };
    try { Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: mediaDevices }); }
    catch (_) {
        try { Object.defineProperty(navigator.mediaDevices, 'enumerateDevices', { configurable: true, value: enumerate }); }
        catch (_) { navigator.mediaDevices.enumerateDevices = enumerate; }
    }
    navigator.mediaDevices.getUserMedia = async constraints => {
        window.dpiTest.requests.push(constraints);
        const requested = constraints.video && constraints.video.deviceId && constraints.video.deviceId.exact;
        if (requested === 'missing-camera') throw new DOMException('Missing device', 'OverconstrainedError');
        const activeId = requested || (constraints.video && constraints.video.facingMode ? 'fake-rear' : 'fake-front');
        const canvas = document.createElement('canvas');
        canvas.width = 1920; canvas.height = 1080;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#234'; ctx.fillRect(0, 0, 1920, 1080);
        // Match the document guide in the real capture code.
        const height = 1080 * 0.85, width = height * 1.586;
        ctx.translate((1920 - width) / 2, (1080 - height) / 2);
        ctx.scale(width / 1600, height / 1009);
        ctx.fillStyle = '#fafcf7'; ctx.fillRect(0, 0, 1600, 1009);
        ctx.fillStyle = '#111';
        function text(value, x, y, size = 42) { ctx.font = size + 'px Arial'; ctx.fillText(value, x, y); }
        text('DOCUMENTO DE PRUEBA', 120, 110, 44);
        text('CUI', 80, 245, 28); text('1234 56789 0101', 70, 325, 44);
        text('NOMBRE / GIVEN NAMES', 565, 245, 23);
        text('MARIA', 565, 300); text('LUCIA', 565, 350);
        text('APELLIDOS / SURNAME', 565, 390, 23);
        text('PEREZ', 565, 440); text('LOPEZ', 565, 490);
        text('NACIONALIDAD', 565, 575, 23); text('GTM', 565, 630);
        text('SEXO', 565, 680, 23);
        text('FECHA DE NACIMIENTO', 565, 745, 23);
        text('09AGO1990', 565, 810);
        const stream = canvas.captureStream(5);
        const track = stream.getVideoTracks()[0];
        const original = track.stop.bind(track);
        track.stop = () => { window.dpiTest.stopped++; original(); };
        track.getSettings = () => ({ deviceId: activeId, width: 1920, height: 1080 });
        window.dpiTest.opened++;
        return stream;
    };
}

async function sampleDpi(page) {
    return page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 1600; canvas.height = 1009;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fafcf7'; ctx.fillRect(0, 0, 1600, 1009);
        ctx.fillStyle = '#111';
        function text(value, x, y, size = 42) { ctx.font = size + 'px Arial'; ctx.fillText(value, x, y); }
        text('DOCUMENTO DE PRUEBA', 120, 110, 44);
        text('CUI', 80, 245, 28); text('1234 56789 0101', 70, 325, 44);
        text('NOMBRE / GIVEN NAMES', 565, 245, 23); text('MARIA', 565, 300); text('LUCIA', 565, 350);
        text('APELLIDOS / SURNAME', 565, 390, 23); text('PEREZ', 565, 440); text('LOPEZ', 565, 490);
        text('FECHA DE NACIMIENTO', 565, 745, 23); text('09AGO1990', 565, 810);
        const portrait = document.createElement('canvas');
        portrait.width = 1009; portrait.height = 1600;
        const rotated = portrait.getContext('2d');
        rotated.translate(portrait.width, 0); rotated.rotate(Math.PI / 2); rotated.drawImage(canvas, 0, 0);
        return portrait.toDataURL('image/png').split(',')[1];
    });
}

async function waitForDpiRead(page) {
    for (let attempt = 0; attempt < 600; attempt++) {
        const status = await page.locator('#dpi-status').textContent();
        if (status.includes('Lectura terminada') || status.includes('Lectura parcial') || status.includes('La lectura no pudo completarse')) return status;
        await page.waitForTimeout(100);
    }
    throw new Error('DPI OCR did not finish: ' + await page.locator('#dpi-status').textContent());
}

(async () => {
 const selected=process.env.VISITS_BROWSER || 'edge';
 const browser=await (selected==='webkit'?webkit:chromium).launch({headless:true,...(selected==='edge'?{channel:'msedge'}:{})});
 try {
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage(), errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/login');
  await page.fill('[name=username]',process.env.VISITS_TEST_USERNAME || 'admin');
  await page.fill('[name=password]',process.env.VISITS_TEST_PASSWORD || 'visits-test-only');
  await Promise.all([page.waitForURL('**/home'),page.click('button[type=submit]')]);
  await page.goto(base+'/visit/pedestrian/create');
  assert.equal(await page.locator('#Fecha_nac').count(),0);
  const photo=await sampleDpi(page);
  await page.locator('#dpi-native-file').setInputFiles({name:'rotated-test.png',mimeType:'image/png',buffer:Buffer.from(photo,'base64')});
  await page.waitForFunction(()=>!document.querySelector('#dpi-use-crop').disabled);
  await page.click('#dpi-rotate-left');
  await page.click('#dpi-use-crop');
  await page.waitForFunction(()=>!document.querySelector('#dpi-review').hidden && document.querySelector('#dpi-progress').hidden && document.querySelector('#dpi-crop-panel').hidden);
  for(const [field,value] of Object.entries({Primer_Nombre:'MARIA',Segundo_Nombre:'LUCIA',Primer_Apellido:'PEREZ',Segundo_Apellido:'LOPEZ',cui:'1234567890101'})) {
   assert.equal(await page.inputValue('#'+field),value);
   assert.equal(await page.locator('#'+field).getAttribute('readonly'),'');
  }
  assert.equal(await page.isDisabled('#dpi-save'),true);
  await page.selectOption('#pedestrian-resident','1');
  await Promise.all([page.waitForURL('**/visit/detailvisit/*'),page.click('#dpi-save')]);
  assert.ok(!(await page.locator('body').innerText()).includes('Fecha Nacimiento:'));
  assert.deepEqual(errors,[]);
  console.log('PASS native rotated photo, real OCR, immutable identity, no birth and Laravel registration');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
