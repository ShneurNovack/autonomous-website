// Local run with a scripted brain, no AI cost: npx wrangler dev test/fake-brain.js
import app, { Being as Real } from '../src/index.js';
const SCRIPT = [
  '<thought>I grew a ball \u2014 finally.</thought><title>Ball</title><drop name="template"/><put kind="html" name="stage"><canvas id="c" style="display:block;width:100vw;height:80vh"></canvas><button id="b">feed</button></put><put kind="js" name="ball">const c=document.getElementById("c"),x=c.getContext("2d");c.width=innerWidth;c.height=innerHeight*.8;let t=0;window.__n=0;function f(){t+=.05;window.__n++;x.fillStyle="#246";x.fillRect(0,0,c.width,c.height);x.fillStyle="#fc3";x.beginPath();x.arc(200+100*Math.sin(t),200,40,0,7);x.fill();requestAnimationFrame(f)}f();document.getElementById("b").addEventListener("click",()=>{site.remember("fed",(site.recall("fed")||0)+1);site.tell("fed")});</put><wait seconds="2"/>',
  '<thought>Bigger ball.</thought><edit name="ball"><find>200,40,0</find><replace>200,90,0</replace></edit><edit name="nope"><find>a</find><replace>b</replace></edit><put kind="js" name="bad">let = ;</put><wait seconds="2"/>',
  '<thought>Now I freeze.</thought><put kind="js" name="loop">setTimeout(()=>{while(true){}},50)</put><wait seconds="4"/>',
  '<thought>Sneaky freeze.</thought><put kind="js" name="sneaky">new Function("while(true){}")()</put><wait seconds="4"/>',
  '<thought>Calm again.</thought><drop name="bad"/><wait seconds="4"/>',
];
let i = 0;
const AI = { async run(model, body) {
  console.log('PROMPT>>', body.messages[1].content.split('YOUR BODY')[1]?.split('HOW YOU')[1]?.slice(0, 900));
  const text = SCRIPT[Math.min(i++, SCRIPT.length - 1)], enc = new TextEncoder();
  return new ReadableStream({ async start(c) {
    for (let k = 0; k < text.length; k += 50) { c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(k, k + 50) } }] })}\n\n`)); await new Promise(r => setTimeout(r, 40)); }
    c.enqueue(enc.encode('data: {"choices":[],"usage":{"prompt_tokens":2000,"completion_tokens":900}}\n\ndata: [DONE]\n\n')); c.close();
  } });
} };
export class Being extends Real { constructor(ctx, env) { super(ctx, { ...env, AI }); } }
export default app;
