import { emailPath, longDate } from '../../lib/newsletter.mjs';

type Email = { slug: string; date: string; title: string; summary: string; picture?: { alt: string; file: string } };
type Picture = { src: string; width: number; height: number };

/**
 * The emails sent so far, on /news/: the newest featured, the others under "Past newsletters". No email, no section;
 * one email, no "Past newsletters". Server-rendered only: `newsletter.mjs` reads files.
 */
export function NewsEmails({ emails, pictures, url }: { emails: Email[]; pictures: Record<string, Picture>; url: (path: string) => string }) {
	const [latest, ...past] = emails;
	if (!latest) return null;
	const picture = latest.picture && pictures[latest.picture.file];
	return (
		<>
			<section className="cat-section" aria-labelledby="latest">
				<div className={picture ? 'wrap news-notes' : 'wrap'}>
					<div className="cat-section-head">
						<p className="cat-eyebrow">
							<span>Latest newsletter</span>
							<time dateTime={latest.date}>{longDate(latest.date)}</time>
						</p>
						<h2 className="cat-h2" id="latest">
							{latest.title}
						</h2>
						<p>{latest.summary}</p>
						<p className="news-more">
							<a href={url(emailPath(latest.slug))} aria-describedby="latest">
								Read the newsletter
							</a>
						</p>
					</div>
					{picture ? <img src={picture.src} width={picture.width} height={picture.height} alt={latest.picture?.alt} loading="lazy" decoding="async" /> : null}
				</div>
			</section>
			{past.length > 0 ? (
				<section className="cat-section" aria-labelledby="past">
					<div className="wrap">
						<div className="cat-section-head">
							<h2 className="cat-h2" id="past">
								Past newsletters
							</h2>
							<ul className="news-list">
								{past.map((e) => (
									<li key={e.slug}>
										<time dateTime={e.date}>{longDate(e.date)}</time>
										<h3>
											<a href={url(emailPath(e.slug))}>{e.title}</a>
										</h3>
										<p>{e.summary}</p>
									</li>
								))}
							</ul>
						</div>
					</div>
				</section>
			) : null}
		</>
	);
}
