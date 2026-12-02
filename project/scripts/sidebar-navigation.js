const dashboardSections = ['#instance-overview', '#activity', '#projects'];

export function initSidebarNavigation() {
  const links = [...document.querySelectorAll('.sidebar .nav-item')];

  function mark() {
    const { pathname, hash } = window.location;
    const page = pathname.split('/').pop();
    const target = ['add-project.html', 'graph.html'].includes(page)
      ? page
      : page === 'suggest.html'
        ? './#projects'
        : dashboardSections.includes(hash)
        ? `./${hash}`
        : './';
    for (const link of links) {
      const current = link.getAttribute('href') === target;
      link.classList.toggle('active', current);
      if (current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  window.addEventListener('hashchange', mark);
  mark();
}
