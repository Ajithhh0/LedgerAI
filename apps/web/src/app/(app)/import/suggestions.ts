import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, unwrap } from "@/lib/api";
import { meQuery } from "@/lib/queries";

const AT_ONCE = 10;

/** What the AI thinks these shops sell: a category for each name that says. A few at a time. */
export function useSuggestions(shops: string[]) {
  const { data: user } = useQuery(meQuery);
  // Asked once per statement, even if the list is worked out again.
  const [names] = useState(() => [...new Set(shops)]);
  const { data, isFetching, isError, hasNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: ["ai", "shops", names],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.POST("/api/v1/ai/shops", {
          body: { names: names.slice(pageParam, pageParam + AT_ONCE) },
        }),
      ),
    initialPageParam: 0,
    getNextPageParam: (_, __, from) => (from + AT_ONCE < names.length ? from + AT_ONCE : undefined),
    enabled: !!user?.ai_on && names.length > 0,
    staleTime: Infinity,
    retry: false,
  });
  useEffect(() => {
    if (hasNextPage && !isFetching && !isError) void fetchNextPage();
  }, [hasNextPage, isFetching, isError, fetchNextPage]);

  return {
    suggested: new Map(data?.pages.flat().map((shop) => [shop.name, shop.category_id])),
    isThinking: isFetching,
  };
}
