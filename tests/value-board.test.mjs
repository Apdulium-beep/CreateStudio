import test from 'node:test';
import assert from 'node:assert/strict';
import {motorSetting,motorValue,filterSetting,filterValue,boardValueAt} from '../src/simulation/value-board.js';
test('Create motor rows encode sign separately from the 1–256 magnitude',()=>{for(const rpm of [-256,-32,-1,1,16,128,256])assert.equal(motorValue(motorSetting(rpm)),rpm);assert.equal(motorValue({row:0,value:999}),-256);assert.equal(motorValue({row:1,value:0}),1);});
test('Create filter rows preserve up-to, exact and the zero any-count value',()=>{for(const mode of ['any','up_to','exactly'])for(const count of [1,16,64]){const value=filterValue(filterSetting({mode,count}));assert.equal(value.mode,mode);assert.equal(value.count,mode==='any'?0:count);}assert.deepEqual(filterValue({row:1,value:0}),{mode:'any',count:0});});
test('dragging clamps endpoints and Shift snaps to real milestones, including 32 RPM',()=>{assert.equal(boardValueAt(-1,1,256),1);assert.equal(boardValueAt(2,1,256),256);assert.equal(boardValueAt(31/255,1,256,32),32);assert.equal(boardValueAt(.5,0,64,16),32);});
