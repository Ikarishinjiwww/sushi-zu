/**
 * 「やること」のタブ（作り直し 2・DESIGN 15 章）。id は空いていた 'lobby'。
 * 順番ではない、みんなで分け合う 7 つ。だれが何をやっているか・何が終わったかが、全員に見える。
 * せかさない: 「まだ」「残り◯個」「あと少し」とは言わない。数は、タブの名前の横の「3/7」だけ。
 */
import type { PanelComponent } from '../../../contracts/app.ts';
import { Button, Icon, PanelShell, Sushi, flashGuide } from '../../../ui/index.ts';
import type { AppContextX } from '../../context.ts';
import { readJobs, type JobState, type PersonView } from '../../jobs/jobs.ts';
import l from './lobby.module.css';

/** そのタブを開いて、相手を 1 回強く光らせる（パネルが描かれるのを少し待つ） */
function tryJob(ctx: AppContextX, j: JobState): void {
  ctx.panel.value = j.def.tab;
  let n = 0;
  const go = () => {
    n += 1;
    if (!flashGuide(j.def.target) && n < 8) setTimeout(go, 150);
  };
  setTimeout(go, 200);
}

function names(ps: PersonView[]): string {
  const shown = ps.slice(0, 2).map((p) => p.name);
  return ps.length > 2 ? `${shown.join('・')} ほか${ps.length - 2}人` : shown.join('・');
}

function Status({ j }: { j: JobState }) {
  if (j.done) {
    return (
      <span class={l.status} data-state="done">
        <span class={l.check} aria-hidden="true">
          <Icon name="check" size={12} stroke={3.4} />
        </span>
        {j.decided ? <span class={l.decided}>決定</span> : j.by ? <Sushi kind={j.by.avatar} size={22} label={`${j.by.name}がやりました`} /> : null}
      </span>
    );
  }
  if (j.viewers.length > 0) {
    return (
      <span class={l.status} data-state="viewing">
        <span class={l.faces} aria-hidden="true">
          {j.viewers.slice(0, 2).map((p) => (
            <Sushi key={p.uid} kind={p.avatar} size={20} />
          ))}
        </span>
        <span class={l.viewing}>{names(j.viewers)} が見ています</span>
      </span>
    );
  }
  return null;
}

const Jobs: PanelComponent = ({ ctx: base }) => {
  const ctx = base as AppContextX;
  const isHost = ctx.store.isHost.value;
  const list = readJobs(ctx);
  const all = list.every((j) => j.done);
  return (
    <PanelShell mission="lobby" title="やること" goal="みんなで、このポスターを仕上げます。どれからでも、だれがやってもOKです" data-testid="panel-jobs">
      {all && (
        <div class={l.allDone} data-testid="jobs-all-done">
          <p>ぜんぶ終わりました。ホストが〔完成にする〕を押すと、PDFを作れます</p>
          {isHost && (
            <Button size="sm" variant="primary" iconEnd="chevronRight" onClick={() => (ctx.panel.value = 'shiage')} data-testid="jobs-open-finish">
              仕上げを開く
            </Button>
          )}
        </div>
      )}
      <ul class={l.jobs} data-testid="jobs">
        {list.map((j) => (
          <li class={l.job} key={j.def.id} data-job={j.def.id} data-done={j.done ? 'true' : 'false'} data-testid="job">
            <span class={l.pic} aria-hidden="true">
              <Sushi kind={j.def.sushi} size={34} />
            </span>
            <span class={l.text}>
              <span class={l.name}>{j.def.name}</span>
              <span class={l.line}>{j.def.line}</span>
            </span>
            <span class={l.side}>
              <Status j={j} />
              <button type="button" class={l.go} onClick={() => tryJob(ctx, j)} data-testid={`job-go-${j.def.id}`}>
                やってみる
              </button>
            </span>
          </li>
        ))}
      </ul>
    </PanelShell>
  );
};

export default Jobs;
