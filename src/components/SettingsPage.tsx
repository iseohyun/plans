import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { ACCENTS, DEFAULTS, FONTS, LANE_COLORS, MAP_LAYOUTS, MAP_SPLIT_SIDES, MAP_VERTICAL_ORDERS, RAIL_SIDES, type Settings } from '../services/settings';
import { DEFAULT_CATEGORIES, UNIPALETTE_7X3, pickNextCategoryColor } from '../services/categories';
import { connectGoogleDrive, getDriveAccessToken, type User } from '../services/firebase';
import type { Plan } from '../types/plan';
import { createPlanFromData, describeError } from '../services/planStore';
import { ShByos, exportPlanAsByosFile, hydrateByosPlan, planToByos } from '../services/byosPlan';
import { LANGS, currentLang, setLang, t } from '../i18n';
import { syncWithGoogleDrive } from '../services/byosStorage';
import { countFirestorePlans, migrateFirestoreToByos } from '../services/firestoreMigrate';
import { useByosSyncState } from '../services/hooks';
import { SeaPicker } from './SeaPicker';
import {
  CheckChip,
  MapAppPicker,
  RoadLevelButtons,
  ScaleControl,
  Seg,
  ThemeIcons,
  Toggle,
  YearSettingsChips,
  isLegendShown,
} from './SettingsParts';
import { ThemeEditor } from './ThemeEditor';
import { PrefetchModeSetting, SavedMapData } from './MapPrefetch';
import { usePrefetch } from '../services/mapPrefetch';
import { showToast } from '../services/toast';
import styles from './Settings.module.css';

/**
 * 전체 설정 페이지(WebApp Common GUI settings-sections 표준):
 * - 최상단 기본세팅 → 지도세팅 → 일정 · 잔디 세팅 → 기타(되돌리기, 단축키는 정보 서랍 › 도움말에 둠)
 * - 번호 없는 접기/펼치기 섹션(<details open><summary>), 내용 묶음에 border 없음
 * - 페이지 제목과 되돌아가기 아이콘(i-undo)은 헤더에 표시하므로 본문 상단에 중복 타이틀을 두지 않음
 * - 상단 설정(화면별 설정)의 모든 항목을 여기서도 동일하게 수정·동기화할 수 있음
 */
export function SettingsPage({
  settings,
  onChange,
  user,
  plans = [],
  onOpenPlan,
}: {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  user?: User | null;
  plans?: Plan[];
  onOpenPlan?: (planId: string) => void;
}) {
  const { state: prefetch, progress } = usePrefetch();
  const syncState = useByosSyncState();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [migrateBusy, setMigrateBusy] = useState(false);
  const [catPickId, setCatPickId] = useState<string | null>(null);
  const [newCatName, setNewCatName] = useState('');
  const [legacyCount, setLegacyCount] = useState<number | null>(null);
  const [exportId, setExportId] = useState('');

  useEffect(() => {
    if (!user) {
      setLegacyCount(null);
      return;
    }
    let alive = true;
    void countFirestorePlans(user.uid)
      .then((n) => {
        if (alive) setLegacyCount(n);
      })
      .catch(() => {
        if (alive) setLegacyCount(null);
      });
    return () => {
      alive = false;
    };
  }, [user]);

  const resetAll = () => {
    onChange({ ...DEFAULTS });
    showToast('설정을 기본값으로 되돌렸습니다');
  };

  const onImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportBusy(true);
    try {
      const doc = await ShByos.readJsonFile(file, 'plan');
      const { plan, hydratedCount } = await hydrateByosPlan(doc);
      const id = await createPlanFromData(user?.uid ?? 'local', {
        title: plan.title,
        entries: plan.entries,
        stays: plan.stays,
        actual: plan.actual,
        basics: plan.basics,
        travelers: plan.travelers,
      });
      showToast(
        hydratedCount > 0
          ? `「${plan.title}」 가져옴 (지역 ${hydratedCount}건 자동 보강)`
          : `「${plan.title}」 가져옴`,
      );
      onOpenPlan?.(id);
    } catch (err) {
      console.error('[plans] BYOS JSON 가져오기 실패', err);
      showToast(`가져오지 못했습니다: ${describeError(err)}`);
    } finally {
      setImportBusy(false);
    }
  };

  const onSyncDrive = async () => {
    setSyncBusy(true);
    try {
      if (!getDriveAccessToken()) {
        await connectGoogleDrive();
      }
      const res = await syncWithGoogleDrive({
        onHydrate: async (doc) => {
          const { plan } = await hydrateByosPlan(doc);
          return planToByos(plan, { rev: doc.meta.rev, updatedBy: doc.meta.updatedBy }).doc;
        },
      });
      showToast(`Google Drive 동기화 완료 (받음 ${res.pulled} · 올림 ${res.pushed})`);
    } catch (err) {
      console.error('[plans] Google Drive 연결/동기화 실패', err);
      showToast(`동기화 실패: ${describeError(err)}`);
    } finally {
      setSyncBusy(false);
    }
  };

  const onMigrateFirestore = async () => {
    if (!user) return;
    if (!confirm('기존 Firestore에 저장된 플랜과 영수증·숙박 캡처를 BYOS 저장소(IndexedDB + Google Drive assets/)로 일괄 복사할까요? 기존 Firestore 데이터는 지우지 않습니다.')) {
      return;
    }
    setMigrateBusy(true);
    try {
      const r = await migrateFirestoreToByos(user.uid);
      showToast(`이전 완료: ${r.migrated}개 복사 · ${r.skipped}개 건너뜀 · 이미지 ${r.assetsExtracted}건 assets 분리`);
    } catch (err) {
      console.error('[plans] Firestore → BYOS 이전 실패', err);
      showToast(`이전 실패: ${describeError(err)}`);
    } finally {
      setMigrateBusy(false);
    }
  };

  const selectedExportPlan = plans.find((p) => p.id === exportId) ?? plans[0] ?? null;
  const onExportSelected = () => {
    if (!selectedExportPlan) return;
    const { filename, strippedImages } = exportPlanAsByosFile(selectedExportPlan);
    showToast(
      strippedImages > 0
        ? `${filename} 내보냄 (Base64 이미지 ${strippedImages}건 제외)`
        : `${filename} 내보냄`,
    );
  };

  return (
    <div className={styles.page}>
      {/* 기본세팅 */}
      <details className={styles.group} open>
        <summary className={styles.groupSummary}>
          <h2 className={styles.groupTitle}>기본세팅</h2>
        </summary>
        <div className={styles.groupBody}>
          <div className={styles.item}>
            <span className={styles.itemLabel}>언어 · Language</span>
            <div className={styles.itemControls} translate="no">
              <Seg label="Language" value={currentLang()} onChange={setLang} options={LANGS} />
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>테마</span>
            <div className={styles.itemControls}>
              <ThemeIcons theme={settings.theme} onTheme={(theme) => onChange({ theme })} />
              {settings.theme === 'custom' && (
                <ThemeEditor value={settings.customTheme} onChange={(customTheme) => onChange({ customTheme })} />
              )}
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>글자 크기</span>
            <div className={styles.itemControls}>
              <ScaleControl label="글자 크기" value={settings.textScale} onChange={(textScale) => onChange({ textScale })} />
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>글꼴</span>
            <div className={styles.itemControls}>
              <Seg label="글꼴" value={settings.font} onChange={(font) => onChange({ font })} options={FONTS} />
            </div>
          </div>
          <div className={`${styles.item} ${styles.railItem}`}>
            <span className={styles.itemLabel}>레일 위치</span>
            <div className={styles.itemControls}>
              <Seg label="레일 위치" value={settings.railSide} onChange={(railSide) => onChange({ railSide })} options={RAIL_SIDES} />
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>강조색</span>
            <div className={styles.itemControls}>
              <p className={styles.muted} style={{ margin: 0 }}>고른 일정 · 지금 구간 선 · 단추에 쓰는 색입니다.</p>
              <div className={styles.swatches} role="radiogroup" aria-label="강조색">
                {ACCENTS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    role="radio"
                    aria-checked={settings.accent === a.id}
                    className={`${styles.swatch} ${settings.accent === a.id ? styles.swatchOn : ''}`}
                    onClick={() => onChange({ accent: a.id })}
                  >
                    <i style={{ background: a.color }} aria-hidden="true" />
                    <span>{a.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </details>

      {/* 지도세팅 */}
      <details className={styles.group} open>
        <summary className={styles.groupSummary}>
          <h2 className={styles.groupTitle}>지도세팅</h2>
        </summary>
        <div className={styles.groupBody}>
          <div className={styles.item}>
            <span className={styles.itemLabel}>바다색</span>
            <div className={styles.itemControls}>
              <p className={styles.muted} style={{ margin: 0 }}>행정경계 지도의 바다 색입니다. 거리 지도의 바다는 지도 그림에 들어 있어 바뀌지 않습니다.</p>
              <SeaPicker settings={settings} onChange={onChange} />
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>지도 기본 보기</span>
            <div className={styles.itemControls}>
              <Seg
                label="지도 기본 보기"
                value={settings.mapDefault}
                onChange={(mapDefault) => onChange({ mapDefault })}
                options={[{ id: 'region', label: '행정구역도' }, { id: 'street', label: '거리 지도' }]}
              />
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>도로 표시</span>
            <div className={styles.itemControls}>
              <RoadLevelButtons value={settings.mapRoadLevel} onChange={(mapRoadLevel) => onChange({ mapRoadLevel })} />
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>지도 표시</span>
            <div className={styles.itemControls}>
              <div className={styles.chipLine}>
                <CheckChip
                  label="범례"
                  checked={isLegendShown(settings.mapShowLegend)}
                  onChange={(on) => onChange({ mapShowLegend: on ? 'true' : 'false' })}
                />
                <CheckChip
                  label="지도 타이틀바"
                  checked={settings.mapShowTitlebar}
                  onChange={(mapShowTitlebar) => onChange({ mapShowTitlebar })}
                />
              </div>
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>지도 글자 크기</span>
            <div className={styles.itemControls}>
              <ScaleControl label="지도 글자 크기" value={settings.mapFontScale} onChange={(mapFontScale) => onChange({ mapFontScale })} />
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>지도 배치</span>
            <div className={styles.itemControls}>
              <Seg label="지도 배치" value={settings.mapLayout} onChange={(mapLayout) => onChange({ mapLayout })} options={MAP_LAYOUTS} />
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>세로 순서</span>
            <div className={styles.itemControls}>
              <Seg label="세로 순서" value={settings.mapVerticalOrder} onChange={(mapVerticalOrder) => onChange({ mapVerticalOrder })} options={MAP_VERTICAL_ORDERS} />
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>2단 지도 위치</span>
            <div className={styles.itemControls}>
              <Seg label="2단 지도 위치" value={settings.mapSplitSide} onChange={(mapSplitSide) => onChange({ mapSplitSide })} options={MAP_SPLIT_SIDES} />
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>지도 미리 받기</span>
            <div className={styles.itemControls}>
              <p className={styles.muted} style={{ margin: 0 }}>
                앞으로 30일 안의 여행 지도(나라 · 지역 경계, 큰길)를 미리 받아 두면 통신이 약한 곳에서도 지도가 보입니다. 거리 지도 그림은 받지 않습니다.
              </p>
              <PrefetchModeSetting value={settings.mapPrefetch} onChange={(mapPrefetch) => onChange({ mapPrefetch })} state={prefetch} />
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>저장한 지도 자료</span>
            <div className={styles.itemControls}>
              <SavedMapData state={prefetch} progress={progress} />
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>기본 지도 앱</span>
            <div className={styles.itemControls}>
              <p className={styles.muted} style={{ margin: 0 }}>위치를 누르면 이 앱으로 엽니다. 해외 위치는 네이버 · 카카오를 골라도 구글 지도로 엽니다.</p>
              <MapAppPicker mapApp={settings.mapApp} onMapApp={(mapApp) => onChange({ mapApp })} />
            </div>
          </div>
        </div>
      </details>

      {/* 일정 · 잔디 세팅 (상단 설정 항목 동기화 포함) */}
      <details className={styles.group} open>
        <summary className={styles.groupSummary}>
          <h2 className={styles.groupTitle}>일정 · 잔디 세팅</h2>
        </summary>
        <div className={styles.groupBody}>
          <div className={styles.item}>
            <span className={styles.itemLabel}>잔디 표시</span>
            <div className={styles.itemControls}>
              <YearSettingsChips settings={settings} onChange={onChange} />
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>타임라인 표시</span>
            <div className={styles.itemControls}>
              <Toggle label="이동 메모 보이기" checked={settings.showMoves} onChange={(showMoves) => onChange({ showMoves })} />
              <Toggle label="Plan B 보이기" checked={settings.showPlanB} onChange={(showPlanB) => onChange({ showPlanB })} />
              <Toggle label="현재 일정 강조" checked={settings.highlightNow} onChange={(highlightNow) => onChange({ highlightNow })} />
              <Toggle label="지난 일정 흐리게" checked={settings.dimPast} onChange={(dimPast) => onChange({ dimPast })} />
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>타임라인 갈래 색</span>
            <div className={styles.itemControls}>
              <Seg label="타임라인 갈래 색" value={settings.laneColor} onChange={(laneColor) => onChange({ laneColor })} options={LANE_COLORS} />
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>이동 메모</span>
            <div className={styles.itemControls}>
              <p className={styles.muted} style={{ margin: 0 }}>타임라인에서 일정 사이에 보이는 「21분 · 3호선」 줄입니다.</p>
              <label className={styles.slider}>
                진하기
                <input
                  type="range"
                  min={0.3}
                  max={1}
                  step={0.05}
                  value={settings.memoOpacity}
                  onChange={(e) => onChange({ memoOpacity: Number(e.target.value) })}
                />
                <span className={styles.value}>{Math.round(settings.memoOpacity * 100)}%</span>
              </label>
              <label className={styles.slider}>
                크기
                <input
                  type="range"
                  min={0.8}
                  max={1.2}
                  step={0.05}
                  value={settings.memoScale}
                  onChange={(e) => onChange({ memoScale: Number(e.target.value) })}
                />
                <span className={styles.value}>{Math.round(settings.memoScale * 100)}%</span>
              </label>
              <div className={styles.preview} aria-hidden="true">
                <div className={styles.pvEntry}><span className={styles.pvTime}>09:00</span>서울 → 부산</div>
                <div className={styles.pvMove}><span className={styles.pvTime}>21분</span><span className={styles.pvBy}>3호선</span></div>
                <div className={styles.pvEntry}><span className={styles.pvTime}>17:30</span>저녁 약속</div>
              </div>
              <button
                type="button"
                className={styles.pillBtn}
                style={{ justifySelf: 'start' }}
                onClick={() => onChange({ memoOpacity: DEFAULTS.memoOpacity, memoScale: DEFAULTS.memoScale })}
              >
                메모 기본값으로
              </button>
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>일정 카테고리</span>
            <div className={styles.itemControls}>
              <p className={styles.muted} style={{ margin: 0 }}>
                기본 4종(관광 · 식사 · 업무 · 활동)을 포함해 카테고리와 색상(UniPalette 7×3 · 최대 거리 자동 배치)을 관리합니다.
              </p>
              <ul className={styles.catList}>
                {settings.categories.map((cat, idx) => {
                  const open = catPickId === cat.id;
                  return (
                    <li key={cat.id} className={styles.catRowWrap}>
                      <div className={styles.catRow}>
                        <button
                          type="button"
                          className={styles.catSwatch}
                          style={{ backgroundColor: cat.color }}
                          title={`색상 변경 (${cat.color})`}
                          aria-label={`${cat.name} 색상 선택`}
                          aria-expanded={open}
                          onClick={() => setCatPickId(open ? null : cat.id)}
                        />
                        <input
                          className={styles.catNameInput}
                          value={DEFAULT_CATEGORIES.some((d) => d.id === cat.id && d.name === cat.name) ? t(cat.name) : cat.name}
                          maxLength={24}
                          aria-label="카테고리 이름"
                          onChange={(e) => {
                            const next = settings.categories.slice();
                            next[idx] = { ...cat, name: e.target.value };
                            onChange({ categories: next });
                          }}
                        />
                        <button
                          type="button"
                          className={styles.catDelBtn}
                          disabled={settings.categories.length <= 1}
                          title="카테고리 삭제"
                          aria-label={`${cat.name} 삭제`}
                          onClick={() => {
                            const next = settings.categories.filter((c) => c.id !== cat.id);
                            if (catPickId === cat.id) setCatPickId(null);
                            onChange({ categories: next });
                          }}
                        >
                          삭제
                        </button>
                      </div>
                      {open && (
                        <div className={styles.catPaletteBox}>
                          <div className={styles.catPaletteGrid} role="group" aria-label="UniPalette 7×3 팔레트">
                            {UNIPALETTE_7X3.map((row, rIdx) =>
                              row.map((hex, cIdx) => (
                                <button
                                  key={`${rIdx}-${cIdx}`}
                                  type="button"
                                  className={`${styles.catPalCell} ${cat.color.toUpperCase() === hex.toUpperCase() ? styles.catPalOn : ''}`}
                                  style={{ backgroundColor: hex }}
                                  title={hex}
                                  aria-label={`색상 ${hex}`}
                                  onClick={() => {
                                    const next = settings.categories.slice();
                                    next[idx] = { ...cat, color: hex };
                                    onChange({ categories: next });
                                  }}
                                />
                              )),
                            )}
                          </div>
                          <label className={styles.catCustomColor}>
                            <span>직접 선택</span>
                            <input
                              type="color"
                              value={cat.color}
                              onChange={(e) => {
                                const next = settings.categories.slice();
                                next[idx] = { ...cat, color: e.target.value.toUpperCase() };
                                onChange({ categories: next });
                              }}
                            />
                            <code>{cat.color}</code>
                          </label>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className={styles.catAddRow}>
                <input
                  className={styles.catNameInput}
                  value={newCatName}
                  maxLength={24}
                  placeholder="새 카테고리 이름 (예: 쇼핑, 휴식)"
                  onChange={(e) => setNewCatName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const name = newCatName.trim();
                      if (!name) return;
                      const color = pickNextCategoryColor(settings.categories);
                      onChange({ categories: [...settings.categories, { id: `cat-${Date.now().toString(36)}`, name, color }] });
                      setNewCatName('');
                    }
                  }}
                />
                <button
                  type="button"
                  className={styles.pillBtn}
                  disabled={!newCatName.trim()}
                  onClick={() => {
                    const name = newCatName.trim();
                    if (!name) return;
                    const color = pickNextCategoryColor(settings.categories);
                    onChange({ categories: [...settings.categories, { id: `cat-${Date.now().toString(36)}`, name, color }] });
                    setNewCatName('');
                  }}
                >
                  + 추가
                </button>
                <button
                  type="button"
                  className={styles.pillBtn}
                  onClick={() => {
                    setCatPickId(null);
                    onChange({ categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })) });
                  }}
                >
                  기본값
                </button>
              </div>
            </div>
          </div>
        </div>
      </details>

      {/* 기타 (BYOS JSON 입출력 · 되돌리기, 단축키는 정보 서랍 › 도움말에 둠) */}
      <details className={styles.group} open>
        <summary className={styles.groupSummary}>
          <h2 className={styles.groupTitle}>기타</h2>
        </summary>
        <div className={styles.groupBody}>
          <div className={styles.item}>
            <span className={styles.itemLabel}>BYOS 저장소</span>
            <div className={styles.itemControls}>
              <p className={styles.muted} style={{ margin: 0 }}>
                {syncState.status === 'synced'
                  ? `Google Drive(iseohyun-data/)와 동기화됨${syncState.lastSyncedAt ? ` · ${new Date(syncState.lastSyncedAt).toLocaleTimeString('ko-KR')}` : ''}`
                  : syncState.status === 'syncing'
                    ? 'Google Drive와 동기화 중…'
                    : syncState.status === 'need-auth'
                      ? 'Google Drive(drive.file) 연결이 필요합니다. 아래 버튼으로 연결하면 내 드라이브에 자동 저장됩니다.'
                      : syncState.status === 'error'
                        ? `동기화 오류: ${syncState.error ?? '알 수 없는 오류'}`
                        : '현재 기기 로컬 저장소(IndexedDB)에 저장 중입니다. Google 로그인으로 내 드라이브에 동기화할 수 있습니다.'}
              </p>
              <div className={styles.chipLine}>
                <button
                  type="button"
                  className={styles.pillBtn}
                  disabled={syncBusy}
                  onClick={() => void onSyncDrive()}
                >
                  {syncBusy
                    ? '동기화 중…'
                    : syncState.driveConnected
                      ? 'Google Drive 지금 동기화'
                      : 'Google Drive 연결'}
                </button>
                {user && legacyCount !== null && legacyCount > 0 && (
                  <button
                    type="button"
                    className={styles.pillBtn}
                    disabled={migrateBusy}
                    title="기존 Firestore의 플랜과 영수증 이미지를 BYOS 저장소(assets/ 분리)로 안전하게 일괄 복사합니다"
                    onClick={() => void onMigrateFirestore()}
                  >
                    {migrateBusy ? '이전 중…' : `기존 Firestore 플랜(${legacyCount}개) → BYOS 일괄 이전`}
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>BYOS JSON</span>
            <div className={styles.itemControls}>
              <p className={styles.muted} style={{ margin: 0 }}>
                SH BYOS 표준(<code>.plan.json</code>) 형식으로 일정을 가져오거나 내보냅니다. 가져올 때 좌표만 있는 일정은 지역 코드를 자동으로 채웁니다.
              </p>
              <div className={styles.chipLine}>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".json,.plan.json,application/json"
                  hidden
                  onChange={(e) => void onImportFile(e)}
                />
                <button
                  type="button"
                  className={styles.pillBtn}
                  disabled={importBusy}
                  title=".plan.json 파일에서 새 플랜을 가져옵니다 (비로그인 로컬 저장소 지원)"
                  onClick={() => fileRef.current?.click()}
                >
                  {importBusy ? '가져오는 중…' : '.plan.json 가져오기'}
                </button>
                {plans.length > 0 && (
                  <>
                    <select
                      aria-label="내보낼 플랜 선택"
                      value={selectedExportPlan?.id ?? ''}
                      onChange={(e) => setExportId(e.target.value)}
                      style={{
                        border: '1px solid var(--line)',
                        borderRadius: 'var(--r-pill)',
                        background: 'var(--surface)',
                        color: 'var(--fg)',
                        padding: '5px 10px',
                        fontSize: '0.84rem',
                        maxWidth: '220px',
                      }}
                    >
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>{p.title || '(제목 없음)'}</option>
                      ))}
                    </select>
                    <button type="button" className={styles.pillBtn} onClick={onExportSelected}>
                      .plan.json 내보내기
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className={styles.item}>
            <span className={styles.itemLabel}>되돌리기</span>
            <div className={styles.itemControls}>
              <button type="button" className={styles.pillBtn} style={{ justifySelf: 'start' }} onClick={resetAll}>
                설정 기본값으로
              </button>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
}
