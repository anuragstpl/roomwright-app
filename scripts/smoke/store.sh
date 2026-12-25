#!/usr/bin/env bash
# Store screenshots (1080x1920): the plan with a sofa selected, the whole flat in 3D, one room
# in 3D, the furniture library, a room's wall lengths, and the plans list.
PKG=com.anuragstpl.roomwright
source "$(dirname "$0")/${SMOKE_HEAD:-head.sh}"
source "$(dirname "$0")/${STORE_HEAD:-store-head.sh}"
store_setup
W='const w=ms=>new Promise(r=>setTimeout(r,ms)); const $=id=>document.getElementById(id);'
NEW='const mk=async(n,s)=>{$("btn-new").click(); await w(700); $("np-name").value=n; $("np-starter-"+s).click(); $("np-unit-metric").click(); $("np-create").click(); await w(1800); $("ed-back").click(); await w(1500);};'
js "(async()=>{$W $NEW await mk('Garden office','room'); await mk('Mum\\'s studio','studio'); await mk('Flat 4B','flat'); return \$('proj-list').innerText.replace(/\n/g,' ')})()"
js "(async()=>{$W document.querySelector('[data-open]').click(); await w(1800); await window.__rw.gesture([[230,380]]); await w(400); return \$('sel-card').innerText.replace(/\n/g,' ')})()"
sshot 1-plan 1
js "(async()=>{$W \$('ed-3d').click(); await w(1800); return \$('v3-title').innerText})()"
sshot 2-3d 1
js "(async()=>{$W \$('v3-room-r1').click(); await w(600); \$('v3-wall-sage').click(); await w(600); \$('v3-right').click(); await w(900); return \$('v3-title').innerText})()"
sshot 3-room-3d 1
js "(async()=>{$W \$('v3-room-all').click(); await w(400); \$('v3-back').click(); await w(600); \$('tool-furniture').click(); await w(1000); return \$('lib-head').innerText})()"
sshot 4-library 1
js "(async()=>{$W \$('lib-back').click(); await w(800); \$('tool-select').click(); await w(200); await window.__rw.gesture([[560,120]]); await w(500); return \$('sel-card').innerText.replace(/\n/g,' ')})()"
sshot 5-room-sizes 1
js "(async()=>{$W \$('ed-back').click(); await w(1600); return \$('proj-list').innerText.replace(/\n/g,' ')})()"
sshot 6-plans 1
finish
