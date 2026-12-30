import {
	type Announcements,
	closestCenter,
	DndContext,
	type DragEndEvent,
	type UniqueIdentifier,
	KeyboardSensor,
	MouseSensor,
	TouchSensor,
	useSensor,
	useSensors
} from '@dnd-kit/core';
import {
	rectSortingStrategy,
	SortableContext,
	sortableKeyboardCoordinates,
	useSortable
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useEffect, useId, useRef } from 'react';
import { COLUMN_CLASS, COLUMNS_CLASS, toColumns } from '~/components/photo-grid';
import type { PhotoEntry } from '~/lib/admin/api';
import { shortDate } from '~/lib/admin/time';
import { cn } from '~/lib/utils';
import type { Source } from './photo-source';
import { Thumb } from './Thumb';

// The photos page's grid: the gallery's order as what it is, a list, on equal
// squares that hold still while dragging, each with what it says about itself
// underneath. The real gallery deals that list into 1, 2 or 3 columns of
// uneven heights, which Preview shows without letting it be dragged.

export type TileState = 'new' | 'edited' | null;

export function SortableGrid({
	photos,
	source,
	selected,
	state,
	onSelect,
	onMove
}: {
	photos: PhotoEntry[];
	source: (file: string) => Source;
	selected: string | null;
	state: (file: string) => TileState;
	onSelect: (file: string) => void;
	onMove: (from: string, to: string) => void;
}) {
	const dndId = useId();
	const sensors = useSensors(
		useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
		// press and hold, so a swipe still scrolls the page
		useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
		// Space picks a tile up, so Enter is left to open it
		useSensor(KeyboardSensor, {
			coordinateGetter: sortableKeyboardCoordinates,
			keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] }
		})
	);

	function onDragEnd({ active, over }: DragEndEvent) {
		if (over && active.id !== over.id) onMove(String(active.id), String(over.id));
	}

	// read out by position and alt text rather than file name
	const spoken = (id: UniqueIdentifier) => {
		const index = photos.findIndex((photo) => photo.file === id);
		return `photo ${index + 1}${photos[index]?.alt ? `, ${photos[index].alt}` : ''}`;
	};
	const place = (id: UniqueIdentifier) => photos.findIndex((photo) => photo.file === id) + 1;
	const announcements: Announcements = {
		onDragStart: ({ active }) => `Picked up ${spoken(active.id)}.`,
		onDragOver: ({ active, over }) =>
			over ? `${spoken(active.id)} is at position ${place(over.id)}.` : undefined,
		onDragEnd: ({ active, over }) =>
			`Dropped ${spoken(active.id)}${over ? ` at position ${place(over.id)}` : ''}.`,
		onDragCancel: ({ active }) => `Put ${spoken(active.id)} back.`
	};

	return (
		<DndContext
			accessibility={{ announcements }}
			id={dndId}
			sensors={sensors}
			collisionDetection={closestCenter}
			onDragEnd={onDragEnd}
		>
			<SortableContext items={photos.map((photo) => photo.file)} strategy={rectSortingStrategy}>
				{/* columns follow the card's width, not the window's: the inspector
				    and the sidebar both take from it */}
				<ol className="grid grid-cols-2 gap-x-3 gap-y-4 @md/grid:grid-cols-3 @2xl/grid:grid-cols-4 @4xl/grid:grid-cols-5">
					{photos.map((photo, index) => (
						<Tile
							key={photo.file}
							photo={photo}
							position={index + 1}
							source={source(photo.file)}
							selected={photo.file === selected}
							state={state(photo.file)}
							onSelect={() => onSelect(photo.file)}
						/>
					))}
				</ol>
			</SortableContext>
		</DndContext>
	);
}

function Tile({
	photo,
	position,
	source,
	selected,
	state,
	onSelect
}: {
	photo: PhotoEntry;
	position: number;
	source: Source;
	selected: boolean;
	state: TileState;
	onSelect: () => void;
}) {
	const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
		id: photo.file
	});
	const meta = [photo.location, shortDate(photo.date)].filter(Boolean).join(' · ');
	const node = useRef<HTMLLIElement | null>(null);

	// stepping through photos in the editor keeps the one open in view
	useEffect(() => {
		if (selected) node.current?.scrollIntoView({ block: 'nearest' });
	}, [selected]);

	return (
		<li
			ref={(element) => {
				node.current = element;
				setNodeRef(element);
			}}
			style={{ transform: CSS.Transform.toString(transform), transition }}
			className={cn(
				'relative min-w-0 touch-manipulation scroll-mt-20 scroll-mb-4',
				isDragging && 'z-10'
			)}
		>
			<button
				type="button"
				onClick={onSelect}
				data-photo={photo.file}
				aria-label={`${position}. ${photo.alt || `${photo.file}, no alt text`}${state ? `, ${state}` : ''}. Enter to edit, Space to move.`}
				aria-current={selected || undefined}
				className="group/tile block w-full cursor-grab scroll-mt-20 scroll-mb-4 rounded-md text-left outline-none active:cursor-grabbing"
				{...attributes}
				{...listeners}
			>
				<span
					className={cn(
						'relative block aspect-square overflow-hidden rounded-md bg-muted ring-offset-2 ring-offset-card transition-shadow group-focus-visible/tile:ring-3 group-focus-visible/tile:ring-foreground/70',
						selected && 'ring-2 ring-foreground',
						isDragging && 'opacity-80 shadow-lg'
					)}
				>
					<Thumb
						source={source}
						sizes="(min-width: 768px) 200px, 45vw"
						className="pointer-events-none size-full object-cover select-none"
					/>
					<span className="absolute top-1.5 left-1.5 rounded-sm bg-background/80 px-1 text-xs text-foreground/70 tabular-nums">
						{position}
					</span>
					{state && (
						<span className="absolute top-1.5 right-1.5 rounded-sm bg-background/80 px-1 text-xs text-foreground/70">
							{state}
						</span>
					)}
				</span>
				<span className="mt-1.5 block truncate text-xs">
					{photo.alt || <span className="text-destructive">no alt text</span>}
				</span>
				<span className="block truncate text-xs text-foreground/60">
					{meta || 'no place or date'}
				</span>
			</button>
		</li>
	);
}

// The real gallery's layout (photo-grid.ts), read-only.
export function Preview({
	photos,
	columns,
	source
}: {
	photos: PhotoEntry[];
	columns: number;
	source: (file: string) => Source;
}) {
	const dealt = toColumns(photos, columns);
	return (
		<div
			className={cn(
				COLUMNS_CLASS,
				columns === 1 && 'mx-auto max-w-sm',
				columns === 2 && 'mx-auto max-w-2xl'
			)}
		>
			{dealt.map((column, index) => (
				<div key={index} className={COLUMN_CLASS}>
					{column.map((photo) => (
						<Thumb
							key={photo.file}
							source={source(photo.file)}
							sizes={`${Math.round(100 / columns)}vw`}
							className="block h-auto w-full"
						/>
					))}
				</div>
			))}
		</div>
	);
}
