<script setup>
// The words of the song on a deck: tap a line to go there, or let the next song come in after it.
import { computed } from 'vue';
import Icon from '../Icon.vue';
import CoverArt from '../CoverArt.vue';
import LyricsPanel from '../LyricsPanel.vue';
import { dj, seekDeck, addPoint, dropPoint, barOf } from '../../store/djBoard.js';
import { lyricsOf } from '../../store/lyrics.js';

const props = defineProps({ deck: { type: Number, required: true } });

const lines = computed(() => {
  const l = lyricsOf(dj.decks[props.deck].track);
  return l.synced ? l.lines : [];
});
const endOf = (n) => Math.min(lines.value[n + 1]?.t ?? Infinity, lines.value[n].t + 7);
const pointAt = (n) => dj.decks[props.deck].points.find((p) => p.go === 'next' && Math.abs(p.t - endOf(n)) <= barOf(props.deck) / 2 + 0.01);
const marked = computed(() => {
  // (short lines: a point belongs to the one that ends closest to it)
  const out = [];
  for (const p of dj.decks[props.deck].points) {
    if (p.go !== 'next') continue;
    let best = -1;
    lines.value.forEach((_, n) => (best < 0 || Math.abs(endOf(n) - p.t) < Math.abs(endOf(best) - p.t)) && (best = n));
    if (best >= 0 && Math.abs(endOf(best) - p.t) <= barOf(props.deck)) out.push(best);
  }
  return out;
});
function markLine(n) {
  const p = marked.value.includes(n) && dj.decks[props.deck].points.filter((x) => x.go === 'next').sort((a, b) => Math.abs(a.t - endOf(n)) - Math.abs(b.t - endOf(n)))[0];
  if (p || pointAt(n)) dropPoint(props.deck, (p || pointAt(n)).id);
  else addPoint(props.deck, endOf(n));
}
</script>

<template>
  <p v-if="!dj.decks[deck].track" class="none">The words show here once a song is on a deck.</p>
  <div v-else class="words">
    <div class="words-head">
      <CoverArt :track="dj.decks[deck].track" class="words-cover" />
      <div class="words-names">
        <b class="ellipsis">{{ dj.decks[deck].track?.title }}</b>
        <span class="ellipsis">{{ dj.decks[deck].track?.artist }}</span>
      </div>
    </div>
    <p v-if="lines.length" class="words-tip">Tap <Icon name="next" :size="12" /> next to a line, and the next song comes in after those words.</p>
    <LyricsPanel big markable :marked="marked" :track="dj.decks[deck].track" :time="dj.decks[deck].pos" @seek="seekDeck(deck, $event)" @mark="markLine" />
  </div>
</template>

<style scoped>
.none {
  margin: auto;
  padding: 24px;
  text-align: center;
  color: var(--muted);
}
.words {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-width: 820px;
  margin: 0 auto;
}
.words-head {
  display: flex;
  align-items: center;
  gap: 14px;
}
.words-cover {
  width: 56px;
}
.words-names {
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.words-names b {
  font-size: 18px;
}
.words-names span {
  color: var(--muted);
}
.words :deep(.ly) {
  flex: 1;
  height: auto;
}
.words-tip {
  margin: 0;
  font-size: 13px;
  color: var(--muted);
}
.words-tip .icon {
  display: inline;
  vertical-align: -1px;
}
@media (max-width: 899px) {
  .words {
    max-width: none;
    width: 100%;
    padding: 0 12px;
  }
}
@media (orientation: landscape) and (max-height: 500px) and (max-width: 1100px) {
  .words {
    gap: 4px;
    max-width: none;
    width: 100%;
    padding: 0 12px;
  }
  .words-cover {
    width: 32px;
  }
  .words-names {
    flex-direction: row;
    align-items: baseline;
    gap: 8px;
  }
  .words-names b {
    font-size: 15px;
  }
}
</style>
