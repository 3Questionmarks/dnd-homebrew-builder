import type { Character, Registry } from '../engine/types'
import { HAS_ACCOUNTS } from '../online/config'
import { useOnline } from '../online/session'
import { SITE_NAME } from '../site'
import { CharacterCard } from './CharactersPage'
import { Link } from './Link'
import { D20 } from './TopNav'

export function HomePage({ chars, last, regFor, create }: { chars: Character[]; /** the character opened last */ last?: Character; regFor: (c: Character) => Registry; create: () => void }) {
  const online = useOnline()
  const [first, ...rest] = SITE_NAME.split(' ') // the rest of the name is coloured
  const recent = last ? [last, ...chars.filter((c) => c !== last).reverse()].slice(0, 3) : []
  return (
    <div className="home">
      <section className="hero">
        <D20 className="hero-die" />
        <h1>{first} <span>{rest.join(' ')}</span></h1>
        <p>A D&D 5e and 5.5e character builder where nothing is fixed. Add your own classes, species, feats and items, or change how the game itself works, and the sheet works it all out for you.</p>
        <p>It's designed to automate the tedious parts of play, and to make room for more complex maths and mechanics that would bog down a pen and paper game.</p>
        <div className="row wrap">
          <button className="cta" onClick={create}>Create a character</button>
          {chars.length > 0 && <Link to={['characters']}>See my characters →</Link>}
        </div>
      </section>

      {recent.length > 0 && <section><h2>Pick up where you left off</h2><div className="char-cards">{recent.map((c) => <CharacterCard key={c.id} char={c} reg={regFor(c)} />)}</div></section>}

      <section>
        <h2>What's here</h2>
        <div className="home-tiles">
          <Link to={['characters']} className="card"><strong>My Characters</strong><span>Build a character step by step, then play from a sheet that rolls the dice and tracks hit points, conditions, rests, time, inventory and quests.</span></Link>
          {HAS_ACCOUNTS && <Link to={['campaigns']} className="card"><strong>My Campaigns</strong><span>Play with friends. The DM picks the rules, and the party shares its hit points, inventory, quests and buffs as they change.</span></Link>}
          <Link to={['rules']} className="card"><strong>Rules</strong><span>Everything the app has in it. Homebrew is explained in full, and the rest links to where it is in the books on D&D Beyond.</span></Link>
          <Link to={['homebrew']} className="card"><strong>Homebrew</strong><span>Write your own content, and override any formula the game uses: proficiency, Armor Class, carrying capacity and more.</span></Link>
        </div>
      </section>

      <section className="home-two">
        <div className="card">
          <h2>New here?</h2>
          <ol>
            <li><button className="linkish" onClick={create}>Create a character</button> and follow the steps under Build.</li>
            <li>Open its Sheet to play. Click any number to roll it.</li>
            <li>Choose the look and house rules you like under <Link to={['settings']}>Settings</Link>. A character can have its own, too.</li>
            {HAS_ACCOUNTS && <li>Got an invite code from a DM? Go to <Link to={['campaigns']}>My Campaigns</Link> and join.</li>}
          </ol>
        </div>
        <div className="card">
          <h2>Where your characters are kept</h2>
          {!HAS_ACCOUNTS ? <p>In this browser, on this computer.</p> : online.phase === 'in' && online.user
            ? <p>You're signed in as <strong>{online.user.name}</strong>. Choose which characters are saved online on your <Link to={['profile']}>profile</Link>. The others stay in this browser.</p>
            : <><p>In this browser, unless you sign in. With an account you can open them on any computer and join campaigns.</p><p><Link to={['profile']}>Sign in or create an account</Link></p></>}
          <p className="muted small">You can also export a character to a file from its page, to keep a copy or pass it on.</p>
        </div>
      </section>

      <section className="card home-host">
        <h2>Found this site by chance?</h2>
        {HAS_ACCOUNTS
          ? <><p>You're welcome to use it. Building characters, playing from the sheet, house rules and homebrew all work without an account, and stay in your browser.</p>
            <p>Making an account needs a code from whoever runs the site. Accounts, characters and pictures are kept on a free database plan with limited space, so the code keeps it to one group of friends and stops it filling up. For online saves and campaigns with your own group, you can host your own copy with your own database. It's free, and you don't need to know how to code.</p></>
          : <p>You're welcome to use it, or to host your own copy and change anything you like. It's free, and you don't need to know how to code.</p>}
        <Link to={['host']}>Read more: how to host your own, with a prompt for an AI assistant to help →</Link>
      </section>

      <p className="muted small">Icons by Lorc, Delapouite and Skoll, from <a href="https://game-icons.net" target="_blank" rel="noreferrer">game-icons.net</a>, <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">CC BY 3.0</a>, recoloured.</p>
    </div>
  )
}
