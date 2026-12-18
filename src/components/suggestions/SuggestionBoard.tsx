import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { PenLine, RefreshCw, Search } from 'lucide-react'
import { useSound } from '../../contexts/SoundContext'
import {
  categories, categoryKeys, getSuggestions, replyToSuggestion, toggleSuggestionUpvote,
  type SuggestionCategory, type SuggestionItem,
} from '../../lib/suggestionsApi'
import { useSuggestionQuery } from '../../lib/useSuggestionQuery'
import { PixelFlask, PixelLetter } from '../pixel/PixelIcons'
import { Mailbox } from './FeedbackArt'
import SuggestionCard from './SuggestionCard'
import SuggestionDialog, { type SuggestionAction } from './SuggestionDialog'
import './SuggestionBoard.css'

const inboxFilters = ['미답변만', '전체', '답변 완료', '숨김 글'] as const
type InboxFilter = typeof inboxFilters[number]

function matches(post: SuggestionItem, filter: InboxFilter, query: string) {
  if (filter === '숨김 글' && !post.is_hidden) return false
  if (filter === '미답변만' && (post.is_hidden || post.teacher_reply)) return false
  if (filter === '답변 완료' && !post.teacher_reply) return false
  if (!query) return true
  const text = [post.title, post.content, post.teacher_reply]
  if ('author_student_code' in post) text.push(post.author_class_name, post.author_student_code, post.author_display_name)
  return text.join(' ').toLowerCase().replace(/\s/g, '').includes(query)
}

function Intro({ write, teacher }: { write: () => void; teacher: boolean }) {
  return <>
    <section className="panel feedback-hero">
      <Mailbox />
      <div>
        <p className="pixel-caption">LAB FEEDBACK BOX</p>
        <h1>연구실 건의함</h1>
        <p className="text-muted">Eomssam-world를 더 재미있게 만들 아이디어를 남겨 주세요!</p>
      </div>
      <div className="grid gap-4">
        <button className="btn" onClick={write}><PenLine size={19} />건의 작성</button>
        {teacher && <Link className="text-center font-pixel text-sm text-brand underline underline-offset-4"
          to="/teacher?tab=suggestions">건의함 관리로 이동</Link>}
      </div>
    </section>
    <aside aria-label="건의함 이용 안내" className="feedback-notice">
      <PixelFlask size={32} />
      <div>
        <p><strong className="text-gold">바른 언어와 존중하는 표현을 사용해 주세요.</strong> (욕설·비방·장난 글은 숨김 처리될 수 있습니다)</p>
        <p>다른 친구들에게는 '익명의 탐험가'로 표시되며, 건전한 소통과 답변을 위해 <strong className="text-brand">선생님께만 작성자 정보가 확인됩니다.</strong></p>
      </div>
    </aside>
  </>
}

type Props = { manage: true; refreshCount: () => void } | { manage?: false; teacher: boolean }

export default function SuggestionBoard(props: Props) {
  const { play } = useSound()
  const [category, setCategory] = useState<SuggestionCategory>()
  const [onlyMine, setOnlyMine] = useState(false)
  const [popular, setPopular] = useState(false)
  const [filter, setFilter] = useState<InboxFilter>('전체')
  const [search, setSearch] = useState('')
  const [dialog, setDialog] = useState<SuggestionAction>()
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>()
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const read = useCallback((signal: AbortSignal) => getSuggestions({ category, onlyMine }, signal), [category, onlyMine])
  const { data, error, loading, refresh } = useSuggestionQuery(read)

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(undefined), 4000)
    return () => window.clearTimeout(timer)
  }, [notice])

  function reload() {
    if (props.manage) props.refreshCount()
    return refresh()
  }

  function saved(text: string) {
    if (dialog?.kind === 'write') {
      setPopular(false)
      setCategory(undefined)
    }
    setDialog(undefined)
    setNotice({ text })
    // Changing a category also starts a fresh read.
    if (dialog?.kind !== 'write' || !category) void reload()
  }

  async function interact(post: SuggestionItem, action: 'vote' | 'hide') {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    try {
      if (action === 'vote') {
        await toggleSuggestionUpvote(post.id)
        play('menuMove')
        await refresh()
      } else {
        await replyToSuggestion(post.id, null, undefined, !post.is_hidden)
        setNotice({ text: post.is_hidden ? '숨김을 해제했어요.' : '다른 학생에게 글을 숨겼어요.' })
        await reload()
      }
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : '요청을 처리하지 못했어요.', error: true })
      void reload()
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  const query = search.toLowerCase().replace(/\s/g, '')
  const posts = (data ?? []).filter(post => matches(post, filter, query))
  if (popular) posts.sort((a, b) => b.upvotes_count - a.upvotes_count)
  const filtered = category || onlyMine || query || filter !== '전체'

  return <div className="feedback-board">
    {props.manage ? <div className="feedback-admin-title">
      <h2 className="flex items-center gap-2 text-2xl"><PixelLetter size={32} />건의함 관리</h2>
      <p className="text-sm text-gold">작성자 정보가 표시됩니다. 화면 공유 시 주의해 주세요.</p>
    </div> : <Intro teacher={props.teacher} write={() => setDialog({ kind: 'write' })} />}

    <section className="feedback-browse" aria-label="건의 목록">
      {props.manage ? <>
        <div className="feedback-tabs" role="group" aria-label="답변 여부">
          {inboxFilters.map(key => <button key={key} aria-pressed={key === filter} onClick={() => setFilter(key)}>{key}</button>)}
        </div>
        <div className="feedback-search">
          <select className="field" aria-label="카테고리 필터" value={category || ''}
            onChange={e => setCategory((e.target.value || undefined) as SuggestionCategory | undefined)}>
            <option value="">전체 카테고리</option>
            {categoryKeys.map(key => <option key={key} value={key}>{categories[key].label}</option>)}
          </select>
          <label className="relative">
            <Search size={19} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
            <input type="search" className="field" placeholder="학급·이름·학번·키워드 검색" aria-label="학급·이름·학번·키워드 검색"
              value={search} onChange={e => setSearch(e.target.value)}/>
          </label>
        </div>
      </> : <div className="feedback-tabs category-tabs" role="group" aria-label="카테고리 필터">
        <button aria-pressed={category === undefined} onClick={() => setCategory(undefined)}>전체</button>
        {categoryKeys.map(key => <button key={key} aria-pressed={category === key} onClick={() => setCategory(key)}>
          <i className={categories[key].color} />{categories[key].label}
        </button>)}
      </div>}
      <div className="feedback-toolbar">
        <span className="mr-auto font-pixel font-bold text-muted">건의 <b className="text-brand">{data ? posts.length : '–'}</b>건</span>
        {!props.manage && <>
          <button className="feedback-mine" role="switch" aria-checked={onlyMine}
            onClick={() => setOnlyMine(v => !v)}><span />내 건의만 보기</button>
          <select aria-label="정렬" value={popular ? 'popular' : 'recent'} onChange={e => setPopular(e.target.value === 'popular')}>
            <option value="recent">최신순</option><option value="popular">공감순</option>
          </select>
        </>}
        <button className="feedback-refresh" onClick={() => void reload()} disabled={loading}
          title="새로고침" aria-label="건의 목록 새로고침"><RefreshCw size={18} /></button>
      </div>
      {error ? <div className="feedback-empty">
        <p role="alert" className="error">{error}</p><button className="btn secondary" onClick={() => void reload()}>다시 시도</button>
      </div> : !data ? <p className="feedback-empty" role="status">건의함을 열고 있어요…</p>
        : !posts.length ? <div className="feedback-empty">
          <PixelLetter size={56} />
          <p className="font-pixel text-lg">{filtered ? '조건에 맞는 건의가 없어요.' : '아직 등록된 건의가 없어요.'}</p>
          {filtered ? <button className="feedback-tool text-brand" onClick={() => {
            setSearch(''); setFilter('전체'); setOnlyMine(false); setCategory(undefined)
          }}>필터 초기화</button> : !props.manage && <p>첫 아이디어를 남겨 보세요!</p>}
        </div> : <div className="grid min-w-0 gap-5">
          {posts.map(post => <SuggestionCard key={post.id} post={post} manage={!!props.manage} busy={busy}
            open={setDialog} vote={() => void interact(post, 'vote')} moderate={() => void interact(post, 'hide')} />)}
        </div>}
    </section>
    {dialog && <SuggestionDialog action={dialog} close={() => setDialog(undefined)} saved={saved} />}
    {notice && <p className={'panel feedback-toast ' + (notice.error ? 'text-alert' : 'text-mint')}
      role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
  </div>
}
