// Ugovor pohrane za izvedbu u memoriji.
import { MemorijskaPohrana } from '../src';
import { testirajUgovor } from './ugovor';

testirajUgovor('memorija', () => new MemorijskaPohrana());
