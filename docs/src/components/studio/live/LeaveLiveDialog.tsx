import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { LeaveAsk } from './leave-ask';

/**
 * LEAVING A LIVE SESSION ASKS IN THE STUDIO'S OWN DIALOG, with a button named for the act (design/editorial.md §Studio
 * buttons that commit): it affects other people and cannot be undone. A no (Cancel, Escape, a tap outside) runs the ask's
 * `cancel`; a yes runs `onConfirm`, which ends or leaves the session and then the action the question held.
 */
export function LeaveLiveDialog({ ask, onClose, onConfirm }: { ask: LeaveAsk | null; onClose: () => void; onConfirm: (ask: LeaveAsk) => void }) {
	const no = () => {
		ask?.cancel?.();
		onClose();
	};
	return (
		<Dialog
			open={!!ask}
			onOpenChange={(o) => {
				if (!o) no();
			}}
		>
			<DialogContent alert data-live-leave>
				<DialogHeader>
					<DialogTitle>{ask?.q.title}</DialogTitle>
					<DialogDescription>{ask?.q.body}</DialogDescription>
				</DialogHeader>
				<DialogFooter>
					<Button variant="outline" onClick={no}>
						Cancel
					</Button>
					<Button
						variant="destructive"
						onClick={() => {
							if (!ask) return;
							onClose();
							onConfirm(ask);
						}}
					>
						{ask?.q.verb}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
