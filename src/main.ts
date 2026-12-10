import './styles/theme.css';
import './styles/hud.css';
import './styles/screens.css';

import { SoundEngine } from './audio/synth.ts';
import {
  applyBattleVictory,
  createNewRun,
  discardConsumable,
  enterNode,
  generateBattleRewards,
} from './engine/run.ts';
import {
  clearSavedRun,
  loadMetaProfile,
  loadRun,
  recordRunOutcome,
  saveMetaProfile,
  saveRun,
} from './engine/storage.ts';
import type { AspectId, BattleState, Difficulty, MetaProfile, RunState } from './engine/types.ts';
import { showAltarModal } from './ui/altarModal.ts';
import { renderAspectSelectScreen } from './ui/aspectSelectScreen.ts';
import { mountBattleScreen, type BattleController } from './ui/battleHud.ts';
import { showCodexModal, type CodexTab } from './ui/codexModal.ts';
import { renderEndScreen } from './ui/endScreen.ts';
import { showEventModal } from './ui/eventModal.ts';
import { renderMapScreen } from './ui/mapScreen.ts';
import { showRewardModal } from './ui/rewardModal.ts';
import { showShopModal } from './ui/shopModal.ts';
import { showShrineModal } from './ui/shrineModal.ts';
import { showSkillTreeModal } from './ui/skillTreeModal.ts';
import { renderTitleScreen } from './ui/titleScreen.ts';
import { showTreasureModal } from './ui/treasureModal.ts';

function bootstrap(): void {
  const appEl = document.getElementById('app');
  if (!appEl) {
    throw new Error('Missing #app root element');
  }

  let meta: MetaProfile = loadMetaProfile();
  let activeRun: RunState | null = loadRun();
  let activeBattle: BattleController | null = null;
  let speedMultiplier: 1 | 2 = 1;
  const sound = new SoundEngine(meta.audioMuted, meta.musicEnabled ?? true);

  const persistMetaAudio = () => {
    const musicOn = sound.isMusicOn();
    if (meta.audioMuted !== sound.isMuted() || (meta.musicEnabled ?? true) !== musicOn) {
      meta = { ...meta, audioMuted: sound.isMuted(), musicEnabled: musicOn };
      saveMetaProfile(meta);
    }
  };

  const cleanupBattle = () => {
    if (activeBattle) {
      activeBattle.destroy();
      activeBattle = null;
    }
  };

  const openCodex = (tab?: CodexTab) => {
    showCodexModal({ run: activeRun, sound, initialTab: tab });
  };

  const persistRun = (run: RunState) => {
    activeRun = run;
    saveRun(run);
    persistMetaAudio();
  };

  const abandonRunToTitle = () => {
    clearSavedRun();
    activeRun = null;
    renderTitle();
  };

  const finishRun = (run: RunState, victory: boolean, defeatReason?: string) => {
    cleanupBattle();
    sound.setMusicMode('ambient');
    const finalRun: RunState = {
      ...run,
      status: victory ? 'victory' : 'defeat',
    };
    activeRun = finalRun;
    meta = recordRunOutcome(meta, finalRun, victory);
    saveMetaProfile(meta);
    clearSavedRun();

    renderEndScreen(appEl, {
      run: finalRun,
      meta,
      victory,
      defeatReason,
      sound,
      callbacks: {
        onReturnToTitle: () => {
          activeRun = loadRun();
          renderTitle();
        },
        onNewDescent: (aspectId: AspectId, difficulty: Difficulty) => {
          startNewRun(aspectId, difficulty);
        },
      },
    });
  };

  const launchBattleForCurrentNode = (run: RunState, seedSalt = 0) => {
    cleanupBattle();
    sound.setMusicMode('battle');
    const zone = run.zones[run.zoneIndex];
    const node = zone.nodes.find((n) => n.id === run.currentNodeId);
    if (!node) {
      renderMap(run);
      return;
    }

    const battleSeed =
      (run.seed ^ ((run.zoneIndex + 1) * 12997) ^ (run.visitedNodeIds.length * 4099) ^ seedSalt) >>>
      0;

    activeBattle = mountBattleScreen(appEl, {
      run,
      node,
      seed: battleSeed,
      sound,
      initialSpeed: speedMultiplier,
      callbacks: {
        onOpenCodex: openCodex,
        onAbandonRun: abandonRunToTitle,
        onAudioChanged: persistMetaAudio,
        onToggleSpeed: () => {
          speedMultiplier = speedMultiplier === 1 ? 2 : 1;
          return speedMultiplier;
        },
        onVictory: (finalBattleState: BattleState) => {
          cleanupBattle();
          const rewards = generateBattleRewards(run, node, finalBattleState.stats);
          const updatedRun = applyBattleVictory(run, finalBattleState, rewards);
          persistRun(updatedRun);

          if (updatedRun.status === 'victory') {
            finishRun(updatedRun, true);
          } else {
            renderMap(updatedRun);
            showRewardModal({
              run: updatedRun,
              sound,
              onUpdateRun: (midRun) => {
                persistRun(midRun);
              },
              onClaimed: (claimedRun) => {
                persistRun(claimedRun);
                renderMap(claimedRun);
              },
            });
          }
        },
        onDefeat: (finalBattleState: BattleState) => {
          const defeatRun: RunState = {
            ...run,
            phylacteryIntegrity: finalBattleState.phylacteryIntegrity,
            stats: {
              ...run.stats,
              kills: run.stats.kills + finalBattleState.stats.kills,
              raised: run.stats.raised + finalBattleState.stats.raised,
              detonations: run.stats.detonations + finalBattleState.stats.detonations,
              friendlyFireHits:
                run.stats.friendlyFireHits + finalBattleState.stats.friendlyFireHits,
              anchorDamageTaken:
                run.stats.anchorDamageTaken + finalBattleState.stats.anchorDamageTaken,
            },
          };
          finishRun(defeatRun, false, finalBattleState.defeatReason);
        },
      },
    });
  };

  const routeRunState = (run: RunState) => {
    persistRun(run);

    switch (run.status) {
      case 'victory':
        finishRun(run, true);
        break;
      case 'defeat':
        finishRun(run, false);
        break;
      case 'battle':
        launchBattleForCurrentNode(run);
        break;
      case 'reward':
        renderMap(run);
        showRewardModal({
          run,
          sound,
          onUpdateRun: (midRun) => {
            persistRun(midRun);
          },
          onClaimed: (claimedRun) => {
            persistRun(claimedRun);
            renderMap(claimedRun);
          },
        });
        break;
      case 'shop':
        renderMap(run);
        showShopModal({
          run,
          sound,
          onUpdateRun: (updated) => {
            persistRun(updated);
            renderMap(updated);
          },
          onLeave: (exitedRun) => {
            persistRun(exitedRun);
            renderMap(exitedRun);
          },
        });
        break;
      case 'shrine':
        renderMap(run);
        showShrineModal({
          run,
          sound,
          onComplete: (nextRun) => {
            persistRun(nextRun);
            renderMap(nextRun);
          },
        });
        break;
      case 'treasure':
        renderMap(run);
        showTreasureModal({
          run,
          sound,
          onClaimed: (nextRun) => {
            persistRun(nextRun);
            renderMap(nextRun);
          },
        });
        break;
      case 'altar':
        renderMap(run);
        showAltarModal({
          run,
          sound,
          onComplete: (nextRun) => {
            persistRun(nextRun);
            renderMap(nextRun);
          },
        });
        break;
      case 'event': {
        renderMap(run);
        if (!run.pendingEventId) {
          const fallback: RunState = { ...run, status: 'map' };
          persistRun(fallback);
          renderMap(fallback);
          break;
        }
        showEventModal({
          run,
          eventId: run.pendingEventId,
          sound,
          onComplete: (nextRun, triggerAmbush) => {
            persistRun(nextRun);
            if (triggerAmbush || nextRun.status === 'battle') {
              launchBattleForCurrentNode(nextRun, 777);
            } else {
              renderMap(nextRun);
            }
          },
        });
        break;
      }
      case 'map':
      default:
        renderMap(run);
        break;
    }
  };

  const renderMap = (run: RunState) => {
    cleanupBattle();
    sound.setMusicMode('ambient');
    renderMapScreen(appEl, {
      run,
      sound,
      callbacks: {
        onEnterNode: (nodeId: string) => {
          const nextRun = enterNode(run, nodeId);
          routeRunState(nextRun);
        },
        onDiscardConsumable: (slotIndex: number) => {
          const nextRun = discardConsumable(run, slotIndex);
          persistRun(nextRun);
          renderMap(nextRun);
        },
        onOpenSkills: () => {
          showSkillTreeModal({
            run,
            sound,
            onUpdateRun: (updated) => {
              persistRun(updated);
            },
            onClose: (finalRun) => {
              persistRun(finalRun);
              renderMap(finalRun);
            },
          });
        },
        onOpenCodex: openCodex,
        onAbandonRun: abandonRunToTitle,
        onAudioChanged: persistMetaAudio,
      },
    });
  };

  const startNewRun = (aspectId: AspectId, difficulty: Difficulty) => {
    const newRun = createNewRun(aspectId, difficulty, undefined, meta.bonusStartingSkillPoints ?? 0);
    routeRunState(newRun);
  };

  const renderAspectSelect = () => {
    cleanupBattle();
    sound.setMusicMode('ambient');
    renderAspectSelectScreen(appEl, {
      sound,
      initialAspect: activeRun?.aspectId,
      initialDifficulty: activeRun?.difficulty,
      callbacks: {
        onBack: renderTitle,
        onEmbark: startNewRun,
      },
    });
  };

  const renderTitle = () => {
    cleanupBattle();
    sound.setMusicMode('ambient');
    renderTitleScreen(appEl, {
      savedRun: activeRun,
      meta,
      sound,
      callbacks: {
        onOpenAspectSelect: renderAspectSelect,
        onContinueRun: () => {
          if (activeRun) {
            routeRunState(activeRun);
          }
        },
        onOpenCodex: () => openCodex('aspects'),
        onAudioChanged: persistMetaAudio,
      },
    });
  };

  renderTitle();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
}
