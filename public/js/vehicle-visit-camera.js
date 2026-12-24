/* Browser camera adapter; registration state and validation stay in Livewire. */
(function () {
    'use strict';

    function initialize(root, component) {
        const form = root.querySelector('#vehicle-visit-form');
        const roles = ['licencia', 'placa', 'visitante'];
        const photoFields = {licencia:'photo1', placa:'photo2', visitante:'photo3'};
        const videoEls = Object.fromEntries(roles.map((role, i) => [role, document.getElementById('video'+(i+1))]));
        const canvasEls = Object.fromEntries(roles.map((role, i) => [role, document.getElementById('canvas'+(i+1))]));
        const cameras = Object.fromEntries(roles.map(role => [role, null]));
        const assignedDevices = Object.fromEntries(roles.map(role => [role, null]));
        const streamsByDevice = new Map();
        const blockedDevices = new Set();
        const enabledRoles = roles.filter(role => form.dataset['photo'+role[0].toUpperCase()+role.slice(1)] === 'true');
        const statusEl = document.getElementById('vehicle-camera-status');
        const retryEl = document.getElementById('vehicle-camera-retry');
        const retryDelays = [250, 500, 1000];
        let activeGeneration = 0, cameraOpening = null, leftPage = false;
        let permissionGranted = false, permissionBlocked = false;
        let media;

        const roleNames = {licencia:'licencia', placa:'placa', visitante:'visitante'};

        function activeStream(stream) {
            return stream && stream.getTracks().some(track => track.readyState !== 'ended');
        }

        function missingRoles() {
            return enabledRoles.filter(role => !activeStream(cameras[role]));
        }

        function showCameraProblem() {
            const missing = missingRoles();
            if (statusEl) {
                statusEl.hidden = missing.length === 0;
                statusEl.style.display = missing.length ? '' : 'none';
                statusEl.textContent = missing.length
                    ? permissionBlocked
                        ? 'Permita el acceso a la cámara en el navegador. Puede guardar sin la foto de '+missing.map(role => roleNames[role]).join(', ')+' o volver a intentarlo.'
                        : 'No se pudo iniciar la cámara de '+missing.map(role => roleNames[role]).join(', ')+'. Puede guardar sin esa foto o volver a intentarlo.'
                    : '';
            }
            if (retryEl) {
                retryEl.hidden = missing.length === 0;
                retryEl.style.display = missing.length ? '' : 'none';
            }
        }

        function reportCameraAvailability(generation) {
            component.call('cameraAvailability', generation, missingRoles()).catch(() => {});
        }

        function dataUriFile(data, role) {
            const comma = data.indexOf(','), mime = data.slice(5, data.indexOf(';'));
            const decoded = atob(data.slice(comma+1)), bytes = new Uint8Array(decoded.length);
            for (let i=0; i<decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
            return new File([bytes], role+'.'+(mime === 'image/png' ? 'png' : 'jpg'), {type:mime});
        }

        function uploadPhoto(generation, role, data) {
            window[photoFields[role]] = data;
            component.upload('uploads.'+generation+'.'+role, dataUriFile(data, role), () => {},
                () => component.call('captureFailed', generation, [role]).catch(() => {}), () => {});
        }

        window.addEventListener('vehicle:reset-cameras', event => {
            activeGeneration = event.detail.generation;
            roles.forEach(role => { window[photoFields[role]] = undefined; });
        });

        window.addEventListener('vehicle:capture', async event => {
            const {generation, roles:requested} = event.detail;
            activeGeneration = generation;
            const deadline = Date.now()+10000;
            while (!leftPage && activeGeneration === generation) {
                const ready = requested.every(role => cameras[role] && videoEls[role].videoWidth && videoEls[role].videoHeight
                    && videoEls[role].readyState >= HTMLMediaElement.HAVE_CURRENT_DATA);
                if (ready || Date.now() >= deadline) break;
                if (requested.some(role => !activeStream(cameras[role]))) await openCameras();
                if (Date.now() >= deadline) break;
                await new Promise(resolve => setTimeout(resolve, 80));
            }
            if (leftPage || activeGeneration !== generation) return;
            const unavailable = [], failed = [];
            for (const role of requested) {
                const video = videoEls[role], canvas = canvasEls[role];
                if (!cameras[role] || !video.videoWidth || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
                    unavailable.push(role);
                    continue;
                }
                try {
                    const scale = Math.min(1, 1280/video.videoWidth, 960/video.videoHeight);
                    canvas.width = Math.round(video.videoWidth*scale);
                    canvas.height = Math.round(video.videoHeight*scale);
                    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
                    const data = canvas.toDataURL('image/jpeg', 0.85);
                    if (!data || data === 'data:,') throw new Error('empty-frame');
                    uploadPhoto(generation, role, data);
                } catch (_) { failed.push(role); }
            }
            if (unavailable.length) component.call('cameraFailed', generation, unavailable).catch(() => {});
            if (failed.length) component.call('captureFailed', generation, failed).catch(() => {});
        });

        window.addEventListener('pagehide', () => {
            leftPage = true;
            new Set(streamsByDevice.values()).forEach(stream => stream.getTracks().forEach(track => track.stop()));
            streamsByDevice.clear();
            roles.forEach(role => { cameras[role] = null; videoEls[role].srcObject = null; });
        });

        function resumeCameras() {
            leftPage = false;
            enabledRoles.forEach(role => {
                if (activeStream(cameras[role])) return;
                cameras[role] = null;
                videoEls[role].srcObject = null;
            });
            if (!missingRoles().length || permissionBlocked) return;
            openCameras();
        }

        if (retryEl) retryEl.addEventListener('click', () => {
            permissionBlocked = false;
            permissionGranted = false;
            blockedDevices.clear();
            openCameras(true);
        });
        window.addEventListener('vehicle:resume-cameras', resumeCameras);
        window.addEventListener('pageshow', resumeCameras);
        window.addEventListener('vehicle:retry-cameras', () => {
            permissionBlocked = false;
            permissionGranted = false;
            blockedDevices.clear();
            openCameras(true);
        });

        function assignedCameras(devices) {
            const configuredAssignments = new Map();
            const usedDevices = new Set(Object.values(assignedDevices).filter(Boolean));
            for (const role of enabledRoles) {
                if (assignedDevices[role]) continue;
                const wanted = form.dataset['camera'+role[0].toUpperCase()+role.slice(1)];
                const device = (wanted && (configuredAssignments.get(wanted)
                    || devices.find(item => item.deviceId === wanted || item.label === wanted)))
                    || devices.find(item => !usedDevices.has(item.deviceId))
                    || devices[0];
                if (!device) continue;
                assignedDevices[role] = device.deviceId;
                usedDevices.add(device.deviceId);
                if (wanted && !configuredAssignments.has(wanted)) configuredAssignments.set(wanted, device);
            }
        }

        function attachCamera(role, stream, deviceId) {
            cameras[role] = stream;
            videoEls[role].srcObject = stream;
            videoEls[role].play().catch(() => {});
            if (!stream.__vehicleCameraEndedHandler) {
                stream.__vehicleCameraEndedHandler = () => {
                    if (!leftPage) setTimeout(() => openCameras(), 0);
                };
                stream.getTracks().forEach(track => track.addEventListener?.('ended', stream.__vehicleCameraEndedHandler, {once:true}));
            }
            streamsByDevice.set(deviceId, stream);
        }

        async function openMissingCameras(allowPermissionPrompt) {
            if (!enabledRoles.length || leftPage) return;
            if (permissionBlocked && !allowPermissionPrompt) return;
            media = navigator.mediaDevices;
            if (!media?.getUserMedia || !media.enumerateDevices) return;
            if (!permissionGranted) {
                if (permissionBlocked && !allowPermissionPrompt) return;
                let permission;
                try {
                    permission = await media.getUserMedia({video:true, audio:false});
                    permission.getTracks().forEach(track => track.stop());
                    permissionGranted = true;
                    permissionBlocked = false;
                } catch (error) {
                    permissionBlocked = ['NotAllowedError', 'SecurityError'].includes(error?.name);
                    return;
                }
            }
            const devices = (await media.enumerateDevices()).filter(device => device.kind === 'videoinput');
            assignedCameras(devices);
            const camerasToOpen = new Map();
            for (const role of missingRoles()) {
                const deviceId = assignedDevices[role];
                if (!deviceId || blockedDevices.has(deviceId)) continue;
                const stream = streamsByDevice.get(deviceId);
                if (activeStream(stream)) {
                    attachCamera(role, stream, deviceId);
                    continue;
                }
                if (!camerasToOpen.has(deviceId)) camerasToOpen.set(deviceId, []);
                camerasToOpen.get(deviceId).push(role);
            }
            for (const [deviceId, deviceRoles] of camerasToOpen) {
                if (leftPage || permissionBlocked) break;
                let stream;
                try {
                    stream = await media.getUserMedia({video:{deviceId:{exact:deviceId}}, audio:false});
                    if (leftPage) {
                        stream.getTracks().forEach(track => track.stop());
                        break;
                    }
                    deviceRoles.forEach(role => attachCamera(role, stream, deviceId));
                } catch (error) {
                    stream?.getTracks().forEach(track => track.stop());
                    if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') blockedDevices.add(deviceId);
                }
            }
        }

        async function openCameras(manualRetry = false) {
            if (manualRetry) {
                permissionBlocked = false;
                permissionGranted = false;
            }
            if (cameraOpening) return cameraOpening;
            cameraOpening = (async () => {
                for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
                    if (leftPage) break;
                    await openMissingCameras(manualRetry && attempt === 0);
                    const canRetry = missingRoles().some(role => assignedDevices[role] && !blockedDevices.has(assignedDevices[role]));
                    if (!canRetry || permissionBlocked || attempt === retryDelays.length) break;
                    await new Promise(resolve => setTimeout(resolve, retryDelays[attempt]));
                }
            })().catch(() => {}).finally(() => {
                cameraOpening = null;
                reportCameraAvailability(activeGeneration);
                showCameraProblem();
            });
            return cameraOpening;
        }

        function scheduleCameraRecovery() {
            if (leftPage || permissionBlocked || cameraOpening) return;
            openCameras();
        }

        navigator.mediaDevices?.addEventListener?.('devicechange', scheduleCameraRecovery);

        openCameras();
    }

    window.VehicleVisitCamera = {initialize};
}());
