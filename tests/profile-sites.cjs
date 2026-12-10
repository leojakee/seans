const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
test('export, remove and restore custom sites with display names and disabled state',async()=>{
    const store=new Map([['sites','["https://test.example"]'],['disabledSites','["https://test.example"]'],['siteNames','{"https://test.example":"Мой сайт"}']]);
    let backup,save;
    const context={localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k),get length(){return store.size},key:i=>[...store.keys()][i]},
        saveLocal:(k,v)=>store.set(k,v),readJson:(s,f)=>JSON.parse(s||f),activeProfile:()=>'main',storeKey:k=>k,profileName:()=>'Test',profiles:()=>[],
        beginDialog(){},el:()=>({isConnected:true,setAttribute(){}}),modal:{append(){}},focus(){},ibtn:(i,t,fn)=>{save=fn;},
        request:async()=>({history:[]}),Cinema:{saveProfileBackup:text=>backup=JSON.parse(text),mirror:()=>''},
        feeds:new Map(),applyMode(){},switchProfile(){},home:null,mirror:''};
    vm.createContext(context);vm.runInContext(fs.readFileSync(require.resolve('../app/src/main/assets/profile.js'),'utf8'),context);
    await context.exportProfile();save();const original=[...store];store.clear();
    assert.equal(context.validProfileBackup(backup),true);
    await context.restoreProfile(backup,{isConnected:true},{});
    for(const [key,value] of original)assert.equal(store.get(key),value);
});
