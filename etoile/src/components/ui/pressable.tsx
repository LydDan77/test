import type { Route } from "next";
import Link from "next/link";
import type { ComponentProps } from "react";

// One element that can be pressed: a link inside the app, a link to another site, or a button.
// Every pressable component in the system (Button, RoundButton, ChangeButton, a tile, a row)
// takes these props, so "is it a link or a button" is decided by whether there is an `href`.
//
//   <Button href="/plans/new">…</Button>                      a link inside the app (typed route)
//   <Button href={`/plans/${id}/car` as Route}>…</Button>     a path built from a variable
//   <Button href="https://www.kayak.com/…" external>…</Button> another site, in a new tab
//   <Button type="submit">…</Button>                          a button (type="button" unless said)

type AnchorRest = Omit<ComponentProps<"a">, "href" | "target" | "rel">;

export type PressableLinkProps = { href: Route; external?: false; prefetch?: boolean | null; replace?: boolean; scroll?: boolean } & AnchorRest;
export type PressableExternalProps = { href: string; external: true } & AnchorRest;
export type PressableButtonProps = { href?: undefined; external?: undefined } & ComponentProps<"button">;
export type PressableProps = PressableLinkProps | PressableExternalProps | PressableButtonProps;

export function Pressable(props: PressableProps) {
  if (props.href === undefined) {
    const { href: _href, external: _external, type = "button", ...rest } = props;
    void _href;
    void _external;
    return <button type={type} {...rest} />;
  }
  if (props.external) {
    const { href, external: _external, ...rest } = props;
    void _external;
    // Another site: a new tab, with no handle on this one.
    return <a href={href} target="_blank" rel="noopener noreferrer" {...rest} />;
  }
  const { href, external: _external, ...rest } = props;
  void _external;
  return <Link href={href} {...rest} />;
}
