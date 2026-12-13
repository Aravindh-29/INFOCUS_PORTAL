import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptsHourInput,formatHourInput,minutesAsHours} from '../src/domain/hour-input.ts';
test('hours accept two decimals, reject third digits, exponent notation and invalid ranges',()=>{
 for(const v of ['','8','8.','8.5','8.50','.5','24.00'])assert.equal(acceptsHourInput(v),true,v);
 for(const v of ['8.500','8.501','24.01','25','-1','1e1','NaN','Infinity','1,5','1.2.3'])assert.equal(acceptsHourInput(v),false,v);
 assert.equal(formatHourInput('8.5'),'8.50');assert.equal(formatHourInput('8'),'8.00');assert.equal(formatHourInput('.'),'');
});
test('two-decimal display preserves every supported whole-minute amount when saved again',()=>{
 for(let n=1;n<=1440;n++){const value=minutesAsHours(n);assert.equal(acceptsHourInput(value),true,value);assert.equal(Math.round(Number(value)*60),n);}
});
