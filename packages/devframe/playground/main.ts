// A client-side router: links change the History API, as an SPA framework does.
// Each page carries real Lighthouse findings, so the dock has something to show.
import './style.css'

const app = document.querySelector('#app')!

const pages: Record<string, { title: string, html: string }> = {
  '/': {
    title: 'Home',
    html: '<h1>Ship fast pages</h1><p>Every route of this app is audited while you work on it.</p>',
  },
  '/pricing': {
    title: 'Pricing',
    html: '<h1>Pricing</h1><p class="faint">Plans start at $9 per month.</p><img src="https://placehold.co/600x300/png" width="600" height="300"><button></button>',
  },
  '/blog/launch': {
    title: 'Launch notes',
    html: '<h1>Launch notes</h1><h4>What changed</h4><p>We rebuilt the editor. <a href="/blog/launch">Click here</a>.</p>',
  },
}

function render(): void {
  // `/slow` renders after a simulated data fetch, as many client-side routes do.
  if (location.pathname === '/slow') {
    document.title = 'Loading'
    app.innerHTML = '<p>Loading</p>'
    setTimeout(() => {
      document.title = 'Slow route'
      app.innerHTML = '<h1>Slow route</h1><img src="https://placehold.co/400x200/png" width="400" height="200">'
    }, 700)
    return
  }
  const page = pages[location.pathname] ?? { title: 'Not found', html: '<h1>Not found</h1>' }
  document.title = page.title
  app.innerHTML = page.html
}

document.addEventListener('click', (event) => {
  const link = (event.target as Element).closest('a')
  if (!link || link.origin !== location.origin)
    return
  event.preventDefault()
  history.pushState(null, '', link.pathname)
  render()
})
addEventListener('popstate', render)
render()
