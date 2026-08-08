import butterfl from '../resources/butterfl.png?url';
import chikori from '../resources/chikori.png?url';
import fire from '../resources/fire.png?url';
import gadi from '../resources/gadi.png?url';
import gorapa from '../resources/gorapa.png?url';
import isang from '../resources/isang.png?url';
import jamman from '../resources/jamman.png?url';
import juju from '../resources/juju.png?url';
import kkobuk from '../resources/kkobuk.png?url';
import koret from '../resources/koret.png?url';
import mangna from '../resources/mangna.png?url';
import minyon from '../resources/minyon.png?url';
import morae from '../resources/morae.png?url';
import mu from '../resources/mu.png?url';
import naon from '../resources/naon.png?url';
import panton from '../resources/panton.png?url';
import pendori from '../resources/pendori.png?url';
import pika from '../resources/pika.png?url';
import pippi from '../resources/pippi.png?url';
import sixtail from '../resources/sixtail.png?url';

export type GameResource = {
  id: string;
  label: string;
  url: string;
};

export const gameResources: GameResource[] = [
  { id: 'butterfl', label: '버터플', url: butterfl },
  { id: 'chikori', label: '치코리타', url: chikori },
  { id: 'fire', label: '파이리', url: fire },
  { id: 'gadi', label: '가디', url: gadi },
  { id: 'gorapa', label: '고라파덕', url: gorapa },
  { id: 'isang', label: '이상해씨', url: isang },
  { id: 'jamman', label: '잠만보', url: jamman },
  { id: 'juju', label: '주주', url: juju },
  { id: 'kkobuk', label: '꼬부기', url: kkobuk },
  { id: 'koret', label: '꼬렛', url: koret },
  { id: 'mangna', label: '망나뇽', url: mangna },
  { id: 'minyon', label: '미뇽', url: minyon },
  { id: 'morae', label: '모래두지', url: morae },
  { id: 'mu', label: '뮤츠', url: mu },
  { id: 'naon', label: 'naon', url: naon },
  { id: 'panton', label: '팬텀', url: panton },
  { id: 'pendori', label: '펭도리', url: pendori },
  { id: 'pika', label: '피카츄', url: pika },
  { id: 'pippi', label: '삐삐', url: pippi },
  { id: 'sixtail', label: '식스테일', url: sixtail },
];

export const defaultGameResource = gameResources.find((resource) => resource.id === 'pika') ?? gameResources[0];
