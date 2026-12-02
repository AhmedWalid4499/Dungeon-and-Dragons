import { useParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { KeyRound } from 'lucide-react';
import { JoinForm } from './HomePage';

export default function JoinPage() {
  const { code = '' } = useParams();
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mx-auto mt-8 max-w-md">
      <div className="card p-8">
        <div className="mb-5 grid h-12 w-12 place-items-center rounded-2xl bg-gold/10 text-gold"><KeyRound className="h-6 w-6" /></div>
        <h1 className="heading text-2xl font-bold"><span className="gold-text">Join a campaign</span></h1>
        <div className="mt-4"><JoinForm initial={code} /></div>
      </div>
    </motion.div>
  );
}
