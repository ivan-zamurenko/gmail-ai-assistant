import test from 'node:test';
import assert from 'node:assert/strict';
import {problemReason,problemTaskFromFind} from '../../bot/src/problemParcel.js';
test('problem projection requires observed physical identity and exports only manual reason and IDs',()=>{
 const source={consNumber:'123456789',address:{contact:'PRIVATE'},scans:[{parcel:'01',type:'CAD',notes:'PRIVATE'}]};
 assert.deepEqual(problemTaskFromFind(source,'1','  Знайти\nв депо  '),{kind:'attention',consignment:'123456789',parcel:'1',reason:'Знайти в депо'});
 for(const parcel of ['0','2','all','01'])assert.throws(()=>problemTaskFromFind(source,parcel,'Перевірити'));
 assert.throws(()=>problemTaskFromFind({...source,scans:[]},'1','Перевірити'));
 assert.throws(()=>problemTaskFromFind({...source,consNumber:'unknown'},'1','Перевірити'));
 for(const reason of ['', ' ', 'x'.repeat(241), 'bad\u0000reason'])assert.throws(()=>problemReason(reason));
});
