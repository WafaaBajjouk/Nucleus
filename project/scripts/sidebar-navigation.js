const dashboardSections = ['#instance-overview', '#activity', '#projects'];

export function initSidebarNavigation() {
  const links = [...document.querySelectorAll('.sidebar .nav-item')];

  function mark() {
    const { pathname, hash } = window.location;
    const target = pathname.endsWith('/add-project.html')
      ? 'add-project.html'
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
