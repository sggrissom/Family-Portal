import * as preact from "preact";
import * as rpc from "vlens/rpc";
import * as server from "../../server";
import { Header, Footer } from "../../layout";
import { PageHeader } from "../../components/PageHeader";
import { PersonSummary } from "../../components/PersonSummary";
import { requireAuthInView } from "../../lib/authHelpers";
import { copy } from "../../lib/copy";
import { canContribute } from "../../lib/authCache";
import { familyTree, offTree, type FamilyTree, type OffTree } from "../../lib/familyTree";
import {
  addRelativePath,
  getIdFromRoute,
  linkToTreePath,
  treePath,
  type TreeRelation,
} from "../../lib/routeHelpers";
import "./tree-styles";

type TreeData = {
  tree: FamilyTree;
  off: OffTree;
  labels: Map<number, string>;
  walked: boolean;
};

export async function fetch(route: string, prefix: string): Promise<rpc.Response<TreeData>> {
  const walked = document.querySelector(".tree-page") !== null;
  const subjectId = getIdFromRoute(route) ?? 0;
  const [[roster, rosterErr], [related, relatedErr]] = await Promise.all([
    server.ListPeople({}),
    server.GetRelationLabels({ subjectId }),
  ]);
  if (!roster || !related) return [null, relatedErr || rosterErr];
  const people = roster.people ?? [];
  const relations = roster.relations ?? [];
  const tree = familyTree(subjectId, people, relations);
  if (!tree) return [null, server.ErrPersonNotFound];
  const labels = new Map((related.labels ?? []).map(entry => [entry.personId, entry.label]));
  return rpc.ok({ tree, off: offTree(subjectId, people, relations, labels), labels, walked });
}

export function view(route: string, prefix: string, data: TreeData): preact.ComponentChild {
  if (!requireAuthInView()) return;
  return (
    <div>
      <Header isHome={false} />
      <main id="app" className="tree-page">
        <PageHeader title={copy.tree.title} lede={copy.tree.lede} />
        <Tree {...data} />
        {canContribute(data.tree.center.familyId) && <AddRelatives tree={data.tree} />}
        <OffTreeLists {...data} />
      </main>
      <Footer />
    </div>
  );
}

const isAlone = ({ parents, siblings, partners, formerPartners, children }: FamilyTree) =>
  [parents, siblings, partners, formerPartners, children].every(group => group.length === 0);

const Tree = ({ tree, off, labels, walked }: TreeData) => {
  const { center, parents, siblings, partners, formerPartners, children } = tree;
  const card = (person: server.Person, former = false) => (
    <a className={former ? "tree-card former" : "tree-card"} href={treePath(person.id)}>
      <PersonSummary person={person} relation={labels.get(person.id) ?? ""} />
    </a>
  );
  const alone = [parents, siblings, partners, formerPartners, children, off.alsoRelated].every(
    group => group.length === 0
  );

  return (
    <div className="tree">
      {parents.length > 0 && (
        <>
          <ul className="tree-parents" aria-label={copy.tree.parents} style={columns(parents)}>
            {parents.map(branch => (
              <li key={branch.person.id}>
                {branch.parents.length > 0 && (
                  <>
                    <ul
                      className="tree-grandparents"
                      aria-label={copy.tree.parentsOf(branch.person.name)}
                      style={columns(branch.parents)}
                    >
                      {branch.parents.map(person => (
                        <li key={person.id}>{card(person)}</li>
                      ))}
                    </ul>
                    <Join couple={branch.parents} former={branch.parentsAreFormer} />
                  </>
                )}
                {card(branch.person)}
              </li>
            ))}
          </ul>
          <Join couple={parents} former={tree.parentsAreFormer} />
        </>
      )}

      <div className="tree-level">
        <div className="tree-side before">
          {siblings.length > 0 && (
            <ul aria-label={copy.tree.siblings}>
              {siblings.map(person => (
                <li key={person.id}>{card(person)}</li>
              ))}
            </ul>
          )}
        </div>
        <div className={children.length > 0 ? "tree-center has-children" : "tree-center"}>
          <a
            className="tree-card centered"
            href={`/profile/${center.id}`}
            ref={walked ? focusCenter : undefined}
          >
            <PersonSummary person={center} relation="" />
            <span className="tree-open">{copy.tree.openProfile}</span>
          </a>
        </div>
        <div className="tree-side after">
          {partners.length + formerPartners.length > 0 && (
            <ul className="tree-partners" aria-label={copy.tree.partners}>
              {partners.map(person => (
                <li key={person.id}>{card(person)}</li>
              ))}
              {formerPartners.map(person => (
                <li key={person.id} className="former">
                  {card(person, true)}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {children.length > 0 && (
        <ul className="tree-children" aria-label={copy.tree.children}>
          {children.map(person => (
            <li key={person.id}>{card(person)}</li>
          ))}
        </ul>
      )}
      {alone && <p className="tree-alone">{copy.tree.alone(center.name)}</p>}
    </div>
  );
};

const ADDABLE: TreeRelation[] = ["parent", "partner", "sibling", "child"];

const AddRelatives = ({ tree }: { tree: FamilyTree }) => (
  <section className="tree-add" aria-labelledby="tree-add">
    <h2 id="tree-add">{copy.tree.addTo(tree.center.name)}</h2>
    <div>
      {ADDABLE.map(relation => (
        <a
          key={relation}
          className="btn btn-secondary btn-small"
          href={addRelativePath(relation, tree.center.id)}
        >
          {copy.tree.add[relation]}
        </a>
      ))}
    </div>
    {isAlone(tree) && (
      <a className="tree-link" href={linkToTreePath(tree.center.id, tree.center.id)}>
        {copy.tree.linkExisting}
      </a>
    )}
  </section>
);

const OffTreeLists = ({ tree: { center }, off, labels }: TreeData) => (
  <>
    {off.alsoRelated.length > 0 && (
      <section className="tree-off" aria-labelledby="tree-also-related">
        <h2 id="tree-also-related">{copy.tree.alsoRelated}</h2>
        <ul>
          {off.alsoRelated.map(person => (
            <li key={person.id}>
              <a href={treePath(person.id)}>
                <PersonSummary person={person} relation={labels.get(person.id)} />
              </a>
            </li>
          ))}
        </ul>
      </section>
    )}
    {off.notConnected.length > 0 && (
      <section className="tree-off" aria-labelledby="tree-not-connected">
        <h2 id="tree-not-connected">{copy.tree.notConnected}</h2>
        <p>{copy.tree.notConnectedHint}</p>
        <ul>
          {off.notConnected.map(person => (
            <li key={person.id}>
              <a href={treePath(person.id)}>
                <PersonSummary person={person} relation="" />
              </a>
              {canContribute(person.familyId) && (
                <a
                  className="btn btn-secondary btn-small"
                  href={linkToTreePath(person.id, center.id)}
                  aria-label={copy.tree.linkPerson(person.name, center.name)}
                >
                  {copy.tree.link}
                </a>
              )}
            </li>
          ))}
        </ul>
      </section>
    )}
  </>
);

const columns = (people: unknown[]) => `--columns: ${people.length}`;

const Join = ({ couple, former }: { couple: unknown[]; former: boolean }) => (
  <div className={former ? "tree-join former" : "tree-join"} style={columns(couple)}>
    {former && <span>{copy.tree.formerPartners}</span>}
  </div>
);

// Following a relative removes the link that had focus, so keyboard focus
// moves to the person now in the center.
function focusCenter(link: HTMLAnchorElement | null) {
  link?.focus({ preventScroll: true });
}
