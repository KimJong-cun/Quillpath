import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'

const server = await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null}, optimizeDeps:{noDiscovery:true}})
try {
  const {ReplyMarkdown} = await server.ssrLoadModule('/src/ReplyMarkdown.tsx')
  const {indexReplyFiles} = await server.ssrLoadModule('/src/replyFileLinks.ts')
  const render = text => renderToStaticMarkup(createElement(ReplyMarkdown, {
    text, files:indexReplyFiles([]), position:0, workspaceVersion:0
  }))
  const formula = String.raw`$$
P_{\mathrm{ess}}^{*}
= \Delta P_{\mathrm{prop,ff}}
+ P_{\mathrm{vdc,PI}}
$$`
  const html = render(formula + '\n其中，前馈项来自推进功率指令。')
  console.log(JSON.stringify({display:html.includes('katex-display'),list:html.includes('<li>'),prose:html.includes('其中，前馈项')}))
  assert.ok(html.includes('katex-display') && !html.includes('<li>') && html.includes('其中，前馈项'))
  assert.ok(render('变量 $$x_i$$。').includes('katex-mathml'))
  assert.ok(!render('$$x^2$$').includes('katex-display'))
  for (const example of ['预算 $5 到 $10', '变量 $x_i$。', '[\n\\alpha\n]', '`$$x$$`', '~~~tex\n'+formula+'\n~~~', '```\n$$x$$\n```', '[普通链接](https://example.com)', '变量 $$x_i'])
    assert.ok(!render(example).includes('class="katex"'))
  const alternate=render(String.raw`其中，\(\Delta P_{\mathrm{prop,ff}}\) 表示变化量。
\[
P_{\mathrm{bat}}^* = \mathrm{LPF}(P_{\mathrm{ess}}^*)
\]`)
  assert.equal(alternate.match(/katex-mathml/g)?.length,2)
  assert.ok(alternate.includes('katex-display'))
  assert.ok(!render('`\\(x_i\\)`').includes('katex-mathml'))
  assert.ok(render('+ 普通列表').includes('<li>'))
  const examples = [
    ['分段函数', String.raw`f(x)=\begin{cases}
-x, & x<0\\
0, & x=0\\
x, & x>0
\end{cases}`],
    ['线性方程组', String.raw`\left\{\begin{aligned}
2x+y&=5\\
x-y&=1
\end{aligned}\right.`],
    ['集合与嵌套大括号', String.raw`\mathcal{F}=\left\{\{1,2\},\{3,4\},\left\{\frac{1}{2}\right\}\right\}`],
    ['上下大括号', String.raw`\overbrace{x_1+\cdots+x_n}^{n}+\underbrace{y_1+\cdots+y_m}_{m}`],
    ['控制工程 · 状态空间', String.raw`\begin{cases}\dot{\mathbf{x}}=A\mathbf{x}+B\mathbf{u}\\\mathbf{y}=C\mathbf{x}+D\mathbf{u}\end{cases}`],
    ['线性代数 · 矩阵乘法', String.raw`\begin{bmatrix}a&b\\c&d\end{bmatrix}\begin{bmatrix}x\\y\end{bmatrix}=\begin{bmatrix}ax+by\\cx+dy\end{bmatrix}`],
    ['微积分 · 高斯积分', String.raw`\int_{-\infty}^{+\infty}e^{-x^2}\,\mathrm{d}x=\sqrt{\pi}`],
    ['概率统计 · 贝叶斯公式', String.raw`P(A\mid B)=\frac{P(B\mid A)P(A)}{P(B)},\quad P(B)>0`],
    ['电气工程 · 平衡三相有功功率', String.raw`P=\sqrt{3}\,U_{\mathrm{L}}I_{\mathrm{L}}\cos\varphi`],
    ['电磁学 · 法拉第定律', String.raw`\oint_{\partial S}\mathbf E\cdot\mathrm d\boldsymbol\ell=-\frac{\mathrm d}{\mathrm dt}\int_S\mathbf B\cdot\mathrm d\mathbf S`],
    ['信号处理 · 离散傅里叶变换', String.raw`X[k]=\sum_{n=0}^{N-1}x[n]e^{-j2\pi kn/N}`],
    ['控制工程 · PID', String.raw`u(t)=K_p e(t)+K_i\int_0^t e(\tau)\,\mathrm d\tau+K_d\frac{\mathrm de(t)}{\mathrm dt}`],
    ['流体力学 · 不可压缩流动', String.raw`\rho\left(\frac{\partial\mathbf u}{\partial t}+(\mathbf u\cdot\nabla)\mathbf u\right)=-\nabla p+\mu\nabla^2\mathbf u+\rho\mathbf g`],
    ['热力学 · 理想气体', String.raw`pV=nRT`],
    ['化学 · 反应方程式', String.raw`2\mathrm{H}_2+\mathrm{O}_2\xrightarrow{\Delta}2\mathrm{H}_2\mathrm{O}`],
    ['机器学习 · 交叉熵', String.raw`\mathcal L=-\frac1N\sum_{i=1}^N\sum_{c=1}^C y_{ic}\log\hat p_{ic}`],
  ]
  for(const [name,tex] of examples){
    const output=render('$$\n'+tex+'\n$$')
    assert.ok(output.includes('katex-display') && output.includes('katex-mathml'),name)
    assert.doesNotMatch(output,/katex-error|<li>|<pre>|#cc0000/i,name)
  }
  const inline=render(String.raw`集合 $$A=\{1,2,3\}$$。`)
  assert.ok(inline.includes('katex-mathml') && !inline.includes('katex-display'))
  console.log('reply math passed',examples.length,'block examples and inline set')
} finally {
  await server.close()
}
