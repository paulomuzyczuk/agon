import { renderToStaticMarkup } from 'react-dom/server';
import Home from '@/app/page';

// MZY-615 / MZY-657: the home page is the day's brief only. The Ask Agon box moved
// out; questions go to the coaching section.
describe('Home page', () => {
  const html = renderToStaticMarkup(<Home />);
  it('has the date line and the verdict heading', () => {
    expect(html).toContain('class="home-verdict"');
  });
  it('has no Ask Agon box and no destination tiles', () => {
    expect(html).not.toContain('Ask Agon');
    expect(html).not.toContain('Ask Agon about today');
    expect(html).not.toContain('class="tile"');
  });
});
