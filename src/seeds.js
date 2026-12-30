// The site is born as one of these boring templates, then decides for itself.
const base = (bg, fg, accent) => `body{font-family:Arial,Helvetica,sans-serif;background:${bg};color:${fg};margin:0}
.wrap{max-width:900px;margin:0 auto;padding:64px 24px}h1{font-size:48px;margin:0 0 16px}p{font-size:18px;line-height:1.6}
button{background:${accent};color:#fff;border:0;padding:14px 24px;font-size:16px;cursor:pointer}`;
export const SEEDS = [
  { title: 'Dependable Plumbing Co.', css: base('#ffffff', '#1c2733', '#0b5cab'),
    html: `<div class="wrap"><h1>Dependable Plumbing Co.</h1><p>Serving the area since 1987. Leaks, drains, water heaters. No job too small.</p><button id="cta">Request a quote</button></div>` },
  { title: 'Synergize', css: base('#f4f5f7', '#15171a', '#4b3fe4'),
    html: `<div class="wrap"><h1>The all in one platform for teams</h1><p>Streamline your workflow. Unlock productivity. Trusted by many companies.</p><button id="cta">Start free trial</button></div>` },
  { title: "Linda's Recipe Corner", css: base('#fff8ee', '#3a2a1c', '#b5451b'),
    html: `<div class="wrap"><h1>Linda's Recipe Corner</h1><p>Before I share this banana bread, let me tell you about the summer of 1994.</p><button id="cta">Jump to recipe</button></div>` },
  { title: 'Under Construction', css: base('#c8c8c8', '#000000', '#006400'),
    html: `<div class="wrap"><h1>Welcome to my homepage</h1><p>This page is under construction. You are visitor number 000001. Check back soon.</p><button id="cta">Sign my guestbook</button></div>` },
];
