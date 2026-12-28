import { AskAgon } from '@/components/AskAgon';
import { HomeBrief } from '@/components/HomeBrief';

// Home (MZY-615, approach D from the Figma "Agon · App" file): today's verdict
// and the few notes worth reading, then Ask Agon. The destination tiles are gone:
// every screen is reachable from the bottom menu (lib/nav.ts).
export default function Home() {
  return (
    <main className="page">
      <HomeBrief />
      <AskAgon />
    </main>
  );
}
