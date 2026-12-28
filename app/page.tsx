import { HomeBrief } from '@/components/HomeBrief';

// Home (MZY-615, approach D from the Figma "Agon · App" file): today's verdict
// and the few notes worth reading. The destination tiles are gone (every screen is
// reachable from the bottom menu, lib/nav.ts) and so is the Ask Agon box: questions
// move to the coaching section (MZY-657). The /api/ask route and services/ask.ts
// stay, the coach will build on them.
export default function Home() {
  return (
    <main className="page">
      <HomeBrief />
    </main>
  );
}
