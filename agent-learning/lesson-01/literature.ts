export type Paper = {
  title: string
  doi?: string
  year: number
}

export function organizePapers(papers: Paper[]) {
  const seenDois = new Set<string>()
  const papersWithDoi: Paper[] = []
  const papersWithoutDoi: Paper[] = []

  for (const paper of papers) {
    const doi = paper.doi?.trim().toLowerCase()

    if (!doi) {
      papersWithoutDoi.push(paper)
      continue
    }

    if (seenDois.has(doi)) continue

    seenDois.add(doi)
    papersWithDoi.push(paper)
  }

  return { papersWithDoi, papersWithoutDoi }
}
