// Run on a disposable emulator with the signed release and its instrumentation APK.
import assert from 'node:assert/strict';
import {adb,webView,appId} from '../tools/device.mjs';
import {test} from 'node:test';

test('2.0.x and 2.1 data survive startup in the release WebView',{skip:!process.env.SEANS_UPGRADE_TEST},async()=>{
    assert.match(adb('shell','getprop','ro.kernel.qemu').toString().trim(),/^1$/);
    for(const format of ['2.0','single','2.1']){
        adb('shell','am','force-stop',appId);
        adb('shell','am','instrument','-e','fixture',format,
            appId+'.test/app.seans.cinema.UpgradeProbe');
        const c=await webView();
        try{
            await c.until("performance.getEntriesByType('navigation')[0]?.type==='reload' && typeof activeProfile==='function' && activeProfile()==='p123' && favorites[0]?.title==='Legacy film'");
            const state=await c.evaluate(`(async()=>{await initialProfile;return {
                favorites,viewings,profiles:profiles(),active:activeProfile(),sites:knownSites(),mode,
                disabled:JSON.parse(localStorage.disabledSites),jobs:(await request('offlineDownload',{action:'list'})).jobs
            }})()`);
            assert.equal(state.favorites[0].title,'Legacy film');assert.equal(state.viewings[0].position,43210);
            assert.equal(state.viewings[0].duration,98765);assert.equal(state.active,'p123');
            assert.ok(state.profiles.some(p=>p.id==='p123' && p.name==='Legacy'));
            assert.ok(state.sites.includes('https://legacy.example'));assert.deepEqual(state.disabled,['https://legacy.example']);
            assert.equal(state.mode,'mobile');
            if(format==='2.1')assert.deepEqual(state.jobs.map(j=>j.title),['Second download','First download']);
            if(format==='single')assert.ok(state.jobs.some(job=>job.title==='Legacy download' && job.id==='legacy'));
        }finally{c.close();}
    }
});
