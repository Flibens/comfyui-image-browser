const assert = require('node:assert/strict');
const path = require('node:path');
const zlib = require('node:zlib');
// Decode Chromium's non-interlaced 8-bit RGB/RGBA screenshots without dependencies.
function png(buffer) {
  let width,height,channels;const parts=[];
  for(let p=8;p<buffer.length;) {
    const n=buffer.readUInt32BE(p),type=buffer.toString('ascii',p+4,p+8),data=buffer.subarray(p+8,p+8+n);
    if(type==='IHDR'){width=data.readUInt32BE(0);height=data.readUInt32BE(4);assert.equal(data[8],8);channels=data[9]===6?4:3;assert.ok([2,6].includes(data[9]));assert.equal(data[12],0);}
    if(type==='IDAT')parts.push(data);p+=n+12;
  }
  const raw=zlib.inflateSync(Buffer.concat(parts)),stride=width*channels,out=Buffer.alloc(height*stride);
  for(let y=0;y<height;y++)for(let x=0;x<stride;x++) {
    const filter=raw[y*(stride+1)],value=raw[y*(stride+1)+1+x],a=x>=channels?out[y*stride+x-channels]:0,b=y?out[(y-1)*stride+x]:0,c=y&&x>=channels?out[(y-1)*stride+x-channels]:0;
    const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c),predictor=[0,a,b,Math.floor((a+b)/2),pa<=pb&&pa<=pc?a:pb<=pc?b:c][filter];
    assert.notEqual(predictor,undefined);out[y*stride+x]=(value+predictor)&255;
  }
  return {width,height,pixel:(x,y)=>[...out.subarray((Math.round(y)*width+Math.round(x))*channels,(Math.round(y)*width+Math.round(x))*channels+3)]};
}
const near=(a,b,message,tolerance=.002)=>assert.ok(Math.abs(a-b)<tolerance,`${message}: ${a} vs ${b}`);
async function metrics(page) {
  return page.evaluate(()=>{
    const s=document.getElementById('compareImageContainer'),a=s.querySelector('.compare-img-front'),b=s.querySelector('.compare-img-back'),m=new DOMMatrix(a.style.transform),r=s.getBoundingClientRect();
    return {x:m.e,y:m.f,zoom:m.a,scaleX:s.offsetWidth/r.width,scaleY:s.offsetHeight/r.height,width:parseFloat(a.style.width),height:parseFloat(a.style.height),rect:{x:r.x,y:r.y,width:r.width,height:r.height},linked:a.style.transform===b.style.transform&&a.style.width===b.style.width&&a.style.height===b.style.height,mode:s.dataset.compareMode,opacity:getComputedStyle(a).opacity,blend:getComputedStyle(a.parentElement).mixBlendMode,frontWidth:a.parentElement.style.width,divider:s.querySelector('#compareSlider').hidden};
  });
}
const mode=(page,value)=>page.locator(`[data-compare-view="${value}"]`).click();
const reset=page=>page.locator('#compareZoomReset').click();
async function drag(page,x,y,dx,dy){await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:6});await page.mouse.up();}
module.exports=async function acceptance(page,browser,scratch){
  let count=0;const pass=name=>{count++;console.log(`PASS ${name}`);};
  await page.waitForFunction(()=>[...document.querySelectorAll('.compare-img')].every(i=>i.complete&&i.naturalWidth>0));
  await reset(page);const box=await page.locator('#compareImageContainer').boundingBox();
  await page.mouse.move(box.x+box.width*.67,box.y+box.height*.35);await page.mouse.wheel(0,-120);
  await page.waitForFunction(()=>document.getElementById('compareZoomLevel').textContent==='110%');
  const anchored=await page.evaluate(()=>{
    const s=document.getElementById('compareImageContainer'),r=s.getBoundingClientRect(),width=s.clientWidth/2,point=window.observedWheel;
    const x=(point.x-r.left)*s.offsetWidth/r.width-s.clientLeft-width,y=(point.y-r.top)*s.offsetHeight/r.height-s.clientTop,m=new DOMMatrix(s.querySelector('.compare-img-front').style.transform);
    return {x:m.e,y:m.f,expectedX:-(x-width/2)*.1,expectedY:-(y-s.clientHeight/2)*.1};
  });
  near(anchored.x,anchored.expectedX,'B/right horizontal anchor');near(anchored.y,anchored.expectedY,'B/right vertical anchor');assert.ok((await metrics(page)).linked);
  pass('pointer-anchored wheel zoom from B/right pane, differing resolutions');
  for(let i=0;i<9;i++)await page.locator('#compareZoomIn').click();
  let before=await metrics(page);await drag(page,before.rect.x+before.rect.width*.7,before.rect.y+before.rect.height*.5,35,24);
  let after=await metrics(page);near(after.x-before.x,35*before.scaleX,'linked horizontal drag');near(after.y-before.y,24*before.scaleY,'linked vertical drag');assert.ok(after.linked);
  pass('linked pan from B pane');
  await mode(page,'difference');let diff=await metrics(page);
  near(diff.x/diff.width,after.x/after.width,'normalized horizontal mode switch');near(diff.y/diff.height,after.y/after.height,'normalized vertical mode switch');
  await page.setViewportSize({width:1000,height:700});await page.waitForTimeout(100);
  const resized=await metrics(page);near(resized.x/resized.width,diff.x/diff.width,'normalized resize x');near(resized.y/resized.height,diff.y/diff.height,'normalized resize y');assert.ok(resized.linked);
  pass('normalized view across mode switching and resize');
  await reset(page);await mode(page,'wipe');before=await metrics(page);
  await drag(page,before.rect.x+before.rect.width*.25,before.rect.y+before.rect.height*.4,before.rect.width*.12,0);
  let wipe=await page.locator('#compareSlider').getAttribute('aria-valuenow');near(Number(wipe),37,'unzoomed wipe drag',1);
  await page.locator('#compareZoomIn').click();before=await metrics(page);const sliderBox=await page.locator('.compare-slider-handle').boundingBox();
  await drag(page,sliderBox.x+15,sliderBox.y+15,45,0);after=await metrics(page);near(after.x,before.x,'divider drag independent pan x');near(after.y,before.y,'divider drag independent pan y');
  assert.ok(Number(await page.locator('#compareSlider').getAttribute('aria-valuenow'))>Number(wipe));
  pass('unzoomed wipe and independent zoomed divider drag');
  await mode(page,'difference');await reset(page);diff=await metrics(page);
  assert.equal(diff.blend,'difference');assert.equal(diff.frontWidth,'100%');assert.equal(diff.opacity,'1');assert.ok(diff.divider&&diff.linked);assert.match(await page.locator('#compareHint').textContent(),/black pixels match/);
  const difference=png(await page.locator('#compareImageContainer').screenshot({path:path.join(scratch,'difference.png')}));
  assert.ok(difference.pixel(difference.width/2,difference.height/2).reduce((a,b)=>a+b,0)>50,'changed pixels colored');
  const fit=Math.min(diff.width/640,diff.height/480),px=1+(diff.width-fit*640)/2+fit*160,py=1+(diff.height-fit*480)/2+fit*100;
  assert.ok(difference.pixel(px,py).every(v=>v<4),'identical pixels black');
  pass('raw difference pixel checks: match black, changes colored');
  await mode(page,'overlay');const amount=page.locator('#compareOverlayAmount');await amount.focus();await amount.press('Home');
  assert.equal((await metrics(page)).opacity,'0');let shot=png(await page.locator('#compareImageContainer').screenshot());assert.deepEqual(shot.pixel(shot.width/2,shot.height/2),[217,87,87]);
  await amount.press('End');assert.equal((await metrics(page)).opacity,'1');shot=png(await page.locator('#compareImageContainer').screenshot());assert.deepEqual(shot.pixel(shot.width/2,shot.height/2),[69,172,144]);
  await amount.press('Home');for(let i=0;i<25;i++)await amount.press('ArrowRight');assert.equal((await metrics(page)).opacity,'0.25');assert.equal(await page.locator('#compareOverlayValue').textContent(),'25%');
  pass('overlay slider 0%, 25%, 100% and actual A/B endpoint pixels');
  for(const view of ['side-by-side','difference','wipe','overlay']){
    await mode(page,view);const m=await metrics(page);assert.equal(m.opacity,view==='overlay'?'0.25':'1');assert.equal(m.blend,view==='difference'?'difference':'normal');assert.equal(m.divider,view!=='wipe');assert.equal(await page.locator(`[data-compare-view="${view}"]`).getAttribute('aria-pressed'),'true');
  }
  pass('mode transitions clear stale blend, opacity and divider styles');
  await page.locator('#compareZoomIn').click();await page.locator('#compareZoomOut').click();near((await metrics(page)).zoom,1,'plus/minus');
  await page.locator('#compareZoomIn').click();await reset(page);after=await metrics(page);near(after.zoom,1,'reset zoom');near(after.x,0,'reset pan x');near(after.y,0,'reset pan y');
  pass('visible plus/minus and reset controls');
  for(const theme of ['graphite','nier']){
    await page.locator('#compareModal .viewer-back').click();await page.locator('#themeSelect').selectOption(theme);await page.locator('#compareBtn').click();
    for(const view of ['wipe','side-by-side','difference','overlay']){
      await mode(page,view);const m=await metrics(page);assert.ok(m.width>0&&m.height>0&&m.linked);const b=await page.locator('[data-compare-view="overlay"]').boundingBox();assert.ok(b.x>=0&&b.x+b.width<=1000);
      const canvasColors=await page.evaluate(()=>({stage:getComputedStyle(document.getElementById('compareImageContainer')).backgroundColor,modal:getComputedStyle(document.getElementById('compareModal')).backgroundColor}));
      assert.equal(canvasColors.stage,canvasColors.modal,`${theme}/${view}: empty compare canvas must match theme, not black`);
      const themedShot=png(await page.locator('#compareImageContainer').screenshot());
      const expectedCanvas=canvasColors.modal.match(/\d+/g).slice(0,3).map(Number);
      assert.deepEqual(themedShot.pixel(3,3),expectedCanvas,`${theme}/${view}: unused fit area must render themed canvas`);
      await page.screenshot({path:path.join(scratch,`${theme}-${view}.png`)});
    }
  }
  pass('all four modes in Graphite and Nier themes');
  await page.setViewportSize({width:560,height:720});await page.waitForTimeout(100);assert.ok((await metrics(page)).height>200);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:path.join(scratch,'narrow-overlay.png')});
  pass('narrow viewport keeps stage and controls within viewport');
  // The existing library toolbar is desktop-oriented; restore it before gallery regression checks.
  await page.setViewportSize({width:1280,height:900});
  await page.locator('#compareModal .viewer-back').click();await page.locator('#compareModeBtn').click();await page.locator('#compareModeBtn').click();await page.locator('.image-card img').nth(0).click();await page.locator('.image-card img').nth(2).click();await page.locator('#compareBtn').click();await mode(page,'side-by-side');
  await page.waitForFunction(()=>[...document.querySelectorAll('.compare-img')].every(i=>i.complete&&i.naturalWidth>0));
  assert.ok(await page.evaluate(()=>{const i=[...document.querySelectorAll('.compare-img')];return i[0].naturalWidth/i[0].naturalHeight!==i[1].naturalWidth/i[1].naturalHeight;}));assert.ok((await metrics(page)).linked);
  pass('different aspect ratios contained in equal linked panes');
  for(let i=0;i<3;i++){await page.locator('#compareModal .viewer-back').click();await page.locator('#compareBtn').click();await page.locator('#compareZoomIn').click();near((await metrics(page)).zoom,1.1,'no multiplied listeners');}
  pass('repeated open/close does not duplicate zoom handlers');
  await page.locator('#compareModal .viewer-back').click();await page.locator('#compareModeBtn').click();await page.locator('.image-card img').first().click();assert.ok(await page.locator('#modal').evaluate(e=>e.classList.contains('active')));await page.locator('#modal .viewer-back').click();
  await page.locator('#multiSelectModeBtn').click();await page.locator('.image-card img').first().click();assert.equal(await page.locator('.image-card.selected').count(),1);await page.locator('#clearSelectionBtn').click();assert.equal(await page.locator('.image-card.selected').count(),0);
  pass('existing viewer and multi-selection/clear selection retained');
  if(process.env.COMPARE_LIVE_URL){
    const live=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];live.on('pageerror',e=>errors.push(e.message));
    await live.route('**/*',route=>route.request().method()==='GET'?route.continue():route.abort());
    await live.goto(process.env.COMPARE_LIVE_URL);await live.locator('.image-card img').first().waitFor();await live.locator('#compareModeBtn').click();await live.locator('.image-card img').nth(0).click();await live.locator('.image-card img').nth(1).click();await live.locator('#compareBtn').click();
    await live.waitForFunction(()=>[...document.querySelectorAll('.compare-img')].every(i=>i.complete&&i.naturalWidth>0));
    for(const view of ['wipe','side-by-side','difference','overlay']){await mode(live,view);assert.ok((await metrics(live)).linked);}
    await mode(live,'side-by-side');const m=await metrics(live);await live.mouse.move(m.rect.x+m.rect.width*.75,m.rect.y+m.rect.height*.4);await live.mouse.wheel(0,-120);await live.waitForFunction(()=>document.getElementById('compareZoomLevel').textContent==='110%');assert.ok((await metrics(live)).linked);
    const names=await live.locator('.compare-label').allTextContents();assert.deepEqual(errors,[]);await live.screenshot({path:path.join(scratch,'live-real-images-side-by-side.png')});pass(`deployed real-output comparison: ${names.join(' / ')}`);
  }
  return count;
};
